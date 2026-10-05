from __future__ import annotations

import json
import math
import secrets
import uuid
from datetime import datetime, timezone

import bleach
import structlog
from pydantic import ValidationError
from rapidfuzz.distance import Levenshtein
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from ..common.exceptions import ConflictError, ForbiddenError, NotFoundError
from ..models.course import CourseRoster, UserCourseAccess
from ..models.game import Game, Question
from ..models.session import GameSession, SessionScore
from ..models.user import User
from ..schemas.admin import (
    GameCreate,
    QuestionCreate,
    QuestionUpdate,
    RosterEntryPatch,
    RosterUploadResult,
)
from ..schemas.game import ScoreResult
from . import roster_service
from . import state_service as state

logger = structlog.get_logger()

# Character set from spec: unambiguous alphanumeric (no 0/O/1/I/L)
_ROOM_CHARSET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
_MAX_CODE_ATTEMPTS = 5

# buzzer/game import bundle format — shared by admin.import_game and the host-scoped
# game.import_game route (see import_game_bundle below).
_SUPPORTED_IMPORT_VERSION = 1
_PROMPT_TAGS = ["b", "i", "br", "u"]


# ---------------------------------------------------------------------------
# Room code generation
# ---------------------------------------------------------------------------


async def generate_room_code(redis: Redis) -> str:
    for _ in range(_MAX_CODE_ATTEMPTS):
        code = "".join(secrets.choice(_ROOM_CHARSET) for _ in range(6))
        if not await redis.exists(f"room:{code}"):
            return code
    raise ConflictError("Could not generate a unique room code — try again")


# ---------------------------------------------------------------------------
# Access validation helpers
# ---------------------------------------------------------------------------


async def assert_host_can_use_course(
    db: AsyncSession, user: User, course_id: int
) -> None:
    """Admin can use any course; USER must have HOST role in user_course_access."""
    if user.role == "ADMIN":
        from ..models.course import Course

        course = await db.get(Course, course_id)
        if not course:
            raise NotFoundError(f"Course {course_id} not found")
        return

    result = await db.execute(
        select(UserCourseAccess).where(
            UserCourseAccess.user_id == user.id,
            UserCourseAccess.course_id == course_id,
            UserCourseAccess.role == "HOST",
        )
    )
    if not result.scalar_one_or_none():
        raise ForbiddenError("You do not have HOST access to this course")


async def assert_host_can_use_game(db: AsyncSession, user: User, game_id: int) -> None:
    """Admin can use any game; USER needs HOST role on the game's own course.

    UserGameAccess (a per-game grant independent of course) is gone (T4, Section 5) —
    course-based HOST access is now the only access model. "Can you use this game"
    is simply "are you a HOST of this game's course," delegated to
    assert_host_can_use_course, per t4-ui-restructuring.md's "Concrete follow-on."
    """
    game = await db.get(Game, game_id)
    if not game:
        raise NotFoundError(f"Game {game_id} not found")
    await assert_host_can_use_course(db, user, game.course_id)


# ---------------------------------------------------------------------------
# Game import (buzzer/game v1 bundle)
# ---------------------------------------------------------------------------


def _normalize_legacy_options(q: dict) -> dict:
    """v1 sample_games.json (T6) stores multiple_choice/multi_select options as plain strings;
    T8 requires {type: "text", value} (or {type: "image", ...}) per item. Convert in place before
    validation so import doesn't need a second legacy-shape carve-out in validate_structure."""
    if q.get("type") not in ("multiple_choice", "multi_select"):
        return q
    config = q.get("config")
    if not isinstance(config, dict):
        return q
    opts = config.get("options")
    if not isinstance(opts, list) or not any(isinstance(o, str) for o in opts):
        return q
    normalized_opts = [
        {"type": "text", "value": o} if isinstance(o, str) else o for o in opts
    ]
    return {**q, "config": {**config, "options": normalized_opts}}


async def import_game_bundle(
    db: AsyncSession, user: User, raw: bytes, course_id: int
) -> Game:
    """
    Parse a buzzer/game v1 JSON bundle and create a Game (under course_id) and its
    questions. Shared by admin.import_game and the host-scoped game.import_game — the
    only difference between callers is which auth dependency gated the request; this
    function checks the caller may use course_id itself (assert_host_can_use_course is a
    no-op access check for ADMIN beyond confirming the course exists, and a real HOST
    check for a USER), so neither router needs its own copy of that check.

    Raises ValueError with a user-facing message on any parse/validation failure —
    callers translate that into their own HTTP error shape (matching the pre-T4 behavior
    of a 422 with that message as `detail`).
    """
    await assert_host_can_use_course(db, user, course_id)

    try:
        bundle = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON: {exc}") from exc

    if bundle.get("format") != "buzzer/game":
        raise ValueError("Unrecognised file format")
    version = bundle.get("version")
    if version != _SUPPORTED_IMPORT_VERSION:
        raise ValueError(
            f"Unsupported version {version!r}; server supports version "
            f"{_SUPPORTED_IMPORT_VERSION}"
        )

    game_data = bundle.get("game", {})
    try:
        game_meta = GameCreate(**{**game_data, "course_id": course_id})
    except Exception as exc:
        raise ValueError(f"Invalid game metadata: {exc}") from exc

    questions_raw = bundle.get("questions", [])
    validated_questions: list[QuestionCreate] = []
    for i, q in enumerate(questions_raw):
        try:
            # context={"import": True} lets validate_structure accept a legacy click_region
            # imageUrl-only question (v1 sample_games.json, T6) with no image — every other
            # caller (create, update_question's merge) passes no context and stays strict.
            q = _normalize_legacy_options(q)
            validated_questions.append(
                QuestionCreate.model_validate(q, context={"import": True})
            )
        except Exception as exc:
            raise ValueError(f"Question {i + 1} invalid: {exc}") from exc

    game = Game(
        title=game_meta.title,
        description=game_meta.description,
        max_players=game_meta.max_players,
        course_id=game_meta.course_id,
    )
    db.add(game)
    await db.flush()

    for idx, q in enumerate(validated_questions):
        clean_prompt = bleach.clean(
            q.prompt, tags=_PROMPT_TAGS, attributes={}, strip=True
        )
        db.add(
            Question(
                game_id=game.id,
                type=q.type,
                grading_type=q.grading_type,
                prompt=clean_prompt,
                prompt_image=q.prompt_image,
                config=q.config,
                answer_data=q.answer_data,
                time_limit_seconds=q.time_limit_seconds,
                points_value=q.points_value,
                order_index=idx,
            )
        )

    await db.commit()
    await db.refresh(game)
    logger.info(
        "game_imported",
        game_id=game.id,
        title=game.title,
        question_count=len(validated_questions),
        course_id=course_id,
    )
    return game


# ---------------------------------------------------------------------------
# Question CRUD + export — shared by admin.py and the host-scoped game.py
# routes (see import_game_bundle above for the same pattern: this function
# checks the caller may use the game's own course_id itself, so neither
# router needs its own copy of that check).
# ---------------------------------------------------------------------------


async def _get_game_or_404_for_course_use(
    db: AsyncSession, user: User, game_id: int
) -> Game:
    game = await db.get(Game, game_id)
    if not game:
        raise NotFoundError(f"Game {game_id} not found")
    await assert_host_can_use_course(db, user, game.course_id)
    return game


async def list_questions(db: AsyncSession, user: User, game_id: int) -> list[Question]:
    await _get_game_or_404_for_course_use(db, user, game_id)
    result = await db.execute(
        select(Question)
        .where(Question.game_id == game_id)
        .order_by(Question.order_index)
    )
    return list(result.scalars().all())


async def create_question(
    db: AsyncSession, user: User, game_id: int, body: QuestionCreate
) -> Question:
    await _get_game_or_404_for_course_use(db, user, game_id)

    clean_prompt = bleach.clean(
        body.prompt, tags=_PROMPT_TAGS, attributes={}, strip=True
    )

    if body.order_index is None:
        result = await db.execute(
            select(Question.order_index)
            .where(Question.game_id == game_id)
            .order_by(Question.order_index.desc())
            .limit(1)
        )
        max_idx = result.scalar_one_or_none()
        order_index = (max_idx + 1) if max_idx is not None else 0
    else:
        order_index = body.order_index

    question = Question(
        game_id=game_id,
        type=body.type,
        grading_type=body.grading_type,
        prompt=clean_prompt,
        prompt_image=body.prompt_image,
        config=body.config,
        answer_data=body.answer_data,
        time_limit_seconds=body.time_limit_seconds,
        points_value=body.points_value,
        order_index=order_index,
    )
    db.add(question)
    await db.flush()
    await db.refresh(question)
    await db.commit()
    return question


async def update_question(
    db: AsyncSession, user: User, game_id: int, question_id: int, body: QuestionUpdate
) -> Question:
    await _get_game_or_404_for_course_use(db, user, game_id)

    result = await db.execute(
        select(Question).where(Question.id == question_id, Question.game_id == game_id)
    )
    question = result.scalar_one_or_none()
    if not question:
        raise NotFoundError(f"Question {question_id} not found in game {game_id}")

    # prompt_image is nullable and has a real "clear it" affordance in the Admin/Host editor
    # (unlike config/answer_data, which are never sent as explicit null) — `body.prompt_image
    # is not None` can't tell "omitted" from "explicitly set to null", so a PUT clearing an
    # image would silently no-op instead of clearing it. model_fields_set distinguishes the two.
    prompt_image_provided = "prompt_image" in body.model_fields_set

    # PUT/POST validation symmetry: re-run the same structural check create() runs whenever a
    # field that check depends on is being changed. grading_type must trigger this too, not just
    # type/config/answer_data — flipping grading_type alone can leave a stale answer_data from
    # the question's previous grading mode. prompt_image must trigger it too: a PUT that sets
    # only prompt_image touches none of the other fields, so without this it would skip
    # validation (and bogus image data) entirely.
    if (
        body.type is not None
        or body.grading_type is not None
        or body.config is not None
        or body.answer_data is not None
        or prompt_image_provided
    ):
        merged = {
            "type": body.type if body.type is not None else question.type,
            "grading_type": (
                body.grading_type
                if body.grading_type is not None
                else question.grading_type
            ),
            "prompt": body.prompt if body.prompt is not None else question.prompt,
            "prompt_image": (
                body.prompt_image if prompt_image_provided else question.prompt_image
            ),
            "config": body.config if body.config is not None else question.config,
            "answer_data": (
                body.answer_data
                if body.answer_data is not None
                else question.answer_data
            ),
            "time_limit_seconds": (
                body.time_limit_seconds
                if body.time_limit_seconds is not None
                else question.time_limit_seconds
            ),
            "points_value": (
                body.points_value
                if body.points_value is not None
                else question.points_value
            ),
        }
        try:
            QuestionCreate(**merged)
        except ValidationError as exc:
            raise ValueError(f"Invalid question structure: {exc}") from exc

    if body.type is not None:
        question.type = body.type
    if body.grading_type is not None:
        question.grading_type = body.grading_type
    if body.prompt is not None:
        question.prompt = bleach.clean(
            body.prompt, tags=_PROMPT_TAGS, attributes={}, strip=True
        )
    if prompt_image_provided:
        question.prompt_image = body.prompt_image
    if body.config is not None:
        question.config = body.config
    if body.answer_data is not None:
        question.answer_data = body.answer_data
    if body.time_limit_seconds is not None:
        question.time_limit_seconds = body.time_limit_seconds
    if body.points_value is not None:
        question.points_value = body.points_value
    if body.order_index is not None:
        question.order_index = body.order_index
    return question


async def delete_question(
    db: AsyncSession, user: User, game_id: int, question_id: int
) -> None:
    await _get_game_or_404_for_course_use(db, user, game_id)

    result = await db.execute(
        select(Question).where(Question.id == question_id, Question.game_id == game_id)
    )
    question = result.scalar_one_or_none()
    if not question:
        raise NotFoundError(f"Question {question_id} not found in game {game_id}")
    await db.delete(question)


async def reorder_questions(
    db: AsyncSession, user: User, game_id: int, order: list[int]
) -> None:
    await _get_game_or_404_for_course_use(db, user, game_id)

    result = await db.execute(select(Question).where(Question.game_id == game_id))
    questions = {q.id: q for q in result.scalars().all()}

    if set(order) != set(questions.keys()):
        raise ConflictError(
            "order list must contain exactly the IDs of all questions in this game"
        )

    for idx, qid in enumerate(order):
        questions[qid].order_index = idx


async def export_game_bundle(
    db: AsyncSession, user: User, game_id: int
) -> tuple[str, bytes]:
    game = await _get_game_or_404_for_course_use(db, user, game_id)

    result = await db.execute(
        select(Question)
        .where(Question.game_id == game_id)
        .order_by(Question.order_index)
    )
    questions = result.scalars().all()

    bundle = {
        "format": "buzzer/game",
        "version": _SUPPORTED_IMPORT_VERSION,
        "game": {
            "title": game.title,
            "description": game.description,
            "max_players": game.max_players,
        },
        "questions": [
            {
                "type": q.type,
                "grading_type": q.grading_type,
                "prompt": q.prompt,
                "prompt_image": q.prompt_image,
                "config": q.config,
                "answer_data": q.answer_data,
                "time_limit_seconds": q.time_limit_seconds,
                "points_value": q.points_value,
            }
            for q in questions
        ],
    }
    safe_title = "".join(c if c.isalnum() or c in " _-" else "_" for c in game.title)
    filename = f"{safe_title}.json"
    content = json.dumps(bundle, indent=2, ensure_ascii=False).encode()
    return filename, content


# ---------------------------------------------------------------------------
# Roster management — shared by admin.py and the host-scoped game.py routes.
# Only the three operations Host actually needs (list, JSON-rows import,
# single-entry patch) are mirrored here; the raw Canvas-CSV upload route
# (admin.upload_roster / roster_service.process_roster_csv) has no caller in
# either frontend's RosterPage.tsx — both do the CSV parsing and column
# mapping client-side and post pre-mapped rows — so it is out of scope.
# ---------------------------------------------------------------------------


async def list_roster(
    db: AsyncSession, user: User, course_id: int
) -> list[CourseRoster]:
    await assert_host_can_use_course(db, user, course_id)
    result = await db.execute(
        select(CourseRoster)
        .where(CourseRoster.course_id == course_id)
        .order_by(CourseRoster.full_name)
    )
    return list(result.scalars().all())


async def import_roster_rows(
    db: AsyncSession, user: User, course_id: int, rows: list[dict[str, str]]
) -> RosterUploadResult:
    await assert_host_can_use_course(db, user, course_id)
    result = await roster_service.process_roster_rows(db, course_id, rows)
    await db.commit()
    return result


async def patch_roster_entry(
    db: AsyncSession,
    user: User,
    course_id: int,
    roster_id: int,
    body: RosterEntryPatch,
) -> CourseRoster:
    await assert_host_can_use_course(db, user, course_id)
    result = await db.execute(
        select(CourseRoster).where(
            CourseRoster.id == roster_id,
            CourseRoster.course_id == course_id,
        )
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise NotFoundError(f"Roster entry {roster_id} not found in course {course_id}")
    if body.is_active is not None:
        entry.is_active = body.is_active
    if body.netid is not None:
        entry.netid = body.netid.strip().lower()
    if body.full_name is not None:
        entry.full_name = body.full_name.strip()
    if body.email is not None:
        entry.email = str(body.email).lower()
    return entry


# ---------------------------------------------------------------------------
# Session lifecycle
# ---------------------------------------------------------------------------


async def create_room(
    db: AsyncSession,
    redis: Redis,
    host: User,
    game_id: int,
    course_id: int,
    max_rooms: int = 50,
) -> GameSession:
    # Validate access
    await assert_host_can_use_course(db, host, course_id)
    await assert_host_can_use_game(db, host, game_id)

    # The game must belong to the requested course. Runs after both access checks
    # (a caller without access gets 403, not a 409 that reveals the game's course)
    # and before the room limit and any Redis/MySQL write.
    game = await db.get(Game, game_id)
    if game.course_id != course_id:
        raise ConflictError(f"Game {game_id} does not belong to course {course_id}")

    # Enforce global room limit — count only LOBBY/IN_PROGRESS rooms.
    # COMPLETED/ABANDONED rooms may linger in Redis briefly for reconnection
    # but do not consume a concurrent-room slot.
    all_room_keys = await redis.keys("room:*")
    room_count = 0
    for key in all_room_keys:
        key_str = key if isinstance(key, str) else key.decode()
        if len(key_str) != 11:  # "room:" (5 chars) + 6-char code
            continue
        room_state_data = await state.get_room_state(redis, key_str[5:])
        if room_state_data and room_state_data.get("status") in (
            "LOBBY",
            "IN_PROGRESS",
        ):
            room_count += 1
    if room_count >= max_rooms:
        raise ConflictError(f"Maximum of {max_rooms} concurrent rooms reached")

    await db.get(Game, game_id)
    room_code = await generate_room_code(redis)

    session = GameSession(
        id=str(uuid.uuid4()),
        room_code=room_code,
        game_id=game_id,
        course_id=course_id,
        host_user_id=host.id,
        status="LOBBY",
    )
    db.add(session)
    await db.flush()
    await db.refresh(session)

    # Store room state in Redis
    await state.set_room_state(
        redis,
        room_code,
        {
            "session_id": session.id,
            "game_id": game_id,
            "course_id": course_id,
            "host_user_id": host.id,
            "status": "LOBBY",
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    logger.info(
        "room_created",
        room_code=room_code,
        session_id=session.id,
        host_id=host.id,
        game_id=game_id,
        course_id=course_id,
    )
    return session


async def get_session_by_code(
    db: AsyncSession, redis: Redis, room_code: str
) -> tuple[GameSession, dict | None]:
    """
    Return (session, redis_state). redis_state is None if Redis has no record
    (session may still be in MySQL as COMPLETED/ABANDONED).
    """
    redis_state = await state.get_room_state(redis, room_code)

    result = await db.execute(
        select(GameSession)
        .where(GameSession.room_code == room_code)
        .options(selectinload(GameSession.game))
    )
    session = result.scalar_one_or_none()
    if not session:
        raise NotFoundError(f"Room '{room_code}' not found or has expired")

    return session, redis_state


async def start_game(
    db: AsyncSession, redis: Redis, session: GameSession
) -> list[Question]:
    """Transition LOBBY → IN_PROGRESS. Returns ordered question list."""
    if session.status != "LOBBY":
        raise ConflictError(f"Cannot start a game in '{session.status}' state")

    result = await db.execute(
        select(Question)
        .where(Question.game_id == session.game_id)
        .order_by(Question.order_index)
    )
    questions = result.scalars().all()
    if not questions:
        raise ConflictError(
            "This game has no questions — add questions before starting"
        )

    session.status = "IN_PROGRESS"
    # Commit immediately so concurrent on_submit_answer handlers in separate DB
    # sessions see IN_PROGRESS rather than the unflushed LOBBY status.
    await db.commit()

    # Update Redis status
    room_state = await state.get_room_state(redis, session.room_code)
    if room_state:
        room_state["status"] = "IN_PROGRESS"
        await state.set_room_state(redis, session.room_code, room_state)

    logger.info("game_started", session_id=session.id, question_count=len(questions))
    return list(questions)


async def complete_game(db: AsyncSession, redis: Redis, session: GameSession) -> None:
    session.status = "COMPLETED"
    session.completed_at = datetime.now(timezone.utc)
    # Commit so player join attempts racing with game_over see COMPLETED.
    await db.commit()
    logger.info("game_completed", session_id=session.id)
    # Keep Redis state 10 more minutes for reconnection, then let it expire naturally


async def abandon_game(db: AsyncSession, redis: Redis, session: GameSession) -> None:
    session.status = "ABANDONED"
    session.completed_at = datetime.now(timezone.utc)
    await db.flush()
    await state.delete_room_state(redis, session.room_code, session.id)
    logger.info("game_abandoned", session_id=session.id)


# ---------------------------------------------------------------------------
# Player authorisation at join time
# ---------------------------------------------------------------------------


async def authorise_player(db: AsyncSession, user: User, session: GameSession) -> str:
    """
    Check whether the player is permitted to join this session.
    Returns the display name to use for the player.
    Raises ForbiddenError / NotFoundError if not authorised.
    """
    if user.role == "GUEST":
        return user.display_name or "Guest"

    if user.role == "ADMIN":
        return user.display_name or user.username or "Admin"

    # OAuth2 user — check course roster
    if user.netid:
        result = await db.execute(
            select(CourseRoster).where(
                CourseRoster.course_id == session.course_id,
                CourseRoster.netid == user.netid,
                CourseRoster.is_active == True,  # noqa: E712
            )
        )
        roster_entry = result.scalar_one_or_none()
        if roster_entry:
            return roster_entry.full_name  # first name from CSV

    # Local account with explicit PLAYER role for this course
    result = await db.execute(
        select(UserCourseAccess).where(
            UserCourseAccess.user_id == user.id,
            UserCourseAccess.course_id == session.course_id,
            UserCourseAccess.role == "PLAYER",
        )
    )
    if result.scalar_one_or_none():
        return user.display_name or user.username or "Player"

    # Local account with HOST role can also join as player
    result = await db.execute(
        select(UserCourseAccess).where(
            UserCourseAccess.user_id == user.id,
            UserCourseAccess.course_id == session.course_id,
            UserCourseAccess.role == "HOST",
        )
    )
    if result.scalar_one_or_none():
        return user.display_name or user.username or "Host"

    raise ForbiddenError("You are not enrolled in the course roster for this game")


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------


def score_by_distance(
    distance: float,
    full_band: float,
    partial_band: float,
    ratio: float,
    max_points: float,
) -> ScoreResult:
    """
    Shared tiered-distance scoring for click_region and numeric_estimate: full credit within
    full_band, partial credit (max_points * ratio) within partial_band, zero beyond it.
    """
    if distance <= full_band:
        return ScoreResult(points_awarded=max_points, is_correct=True)
    if distance <= partial_band:
        return ScoreResult(points_awarded=max_points * ratio, is_correct=False)
    return ScoreResult(points_awarded=0, is_correct=False)


def credit_tier(distance: float, full_band: float, partial_band: float) -> str:
    """Same tiering as score_by_distance, as a label instead of points — used for bucketing."""
    if distance <= full_band:
        return "full"
    if distance <= partial_band:
        return "partial"
    return "miss"


def bucket_click_region(x: float, y: float, tier: str, grid: float = 0.05) -> str:
    """
    Coarse grid-cell key for a click_region tap, for the answer-distribution heatmap. Rounds to a
    fixed number of decimals (not just to the nearest grid step) before formatting — grid steps
    like 0.05 don't have exact binary float representations, so round(x/grid)*grid alone can
    stringify as e.g. 0.30000000000000004 and split one intended bucket across several keys.
    """
    bx = round(round(x / grid) * grid, 2)
    by = round(round(y / grid) * grid, 2)
    return f"{bx}_{by}:{tier}"


def calculate_score(question: Question, answer_data: dict) -> ScoreResult:
    """
    Calculate points for a player's answer.
    COMPLETENESS: any answer = full points, no answer = 0
    ACCURACY:     points come from answer_data.answer_points per selected option
    """
    if not answer_data:
        return ScoreResult(points_awarded=0, is_correct=False)

    if question.grading_type == "COMPLETENESS":
        return ScoreResult(points_awarded=question.points_value, is_correct=True)

    # ACCURACY
    if question.type == "multiple_choice":
        selected = answer_data.get("selectedIndex")
        if selected is None:
            return ScoreResult(points_awarded=0, is_correct=False)
        pts_list: list[float] = question.answer_data.get("answer_points", [])
        if not (0 <= selected < len(pts_list)):
            return ScoreResult(points_awarded=0, is_correct=False)
        points = pts_list[selected]
        return ScoreResult(
            points_awarded=points,
            is_correct=(points == question.points_value),
        )

    if question.type == "true_false":
        selected = answer_data.get("selectedValue")
        if selected is None:
            return ScoreResult(points_awarded=0, is_correct=False)
        pts_map: dict = question.answer_data.get("answer_points", {})
        key = "true" if selected else "false"
        points = pts_map.get(key, 0)
        return ScoreResult(
            points_awarded=points,
            is_correct=(points == question.points_value),
        )

    if question.type == "fill_in_the_blank":
        text = " ".join((answer_data.get("text") or "").lower().split())
        if not text:
            return ScoreResult(points_awarded=0, is_correct=False)
        accepted = [
            " ".join(a.lower().split())
            for a in question.answer_data.get("acceptedAnswers", [])
        ]
        answer_pts: list[float] = question.answer_data.get("answerPoints", [])
        max_dist = int(question.answer_data.get("editDistance", 0))
        best: float = 0.0
        for i, a in enumerate(accepted):
            if Levenshtein.distance(text, a) <= max_dist:
                pts = answer_pts[i] if i < len(answer_pts) else question.points_value
                best = max(best, pts)
        return ScoreResult(
            points_awarded=best,
            is_correct=(best >= question.points_value),
        )

    if question.type == "multi_select":
        selected = answer_data.get("selectedIndices")
        if not isinstance(selected, list):
            return ScoreResult(points_awarded=0, is_correct=False)
        pts_list: list[float] = question.answer_data.get("answer_points", [])
        raw = sum(
            pts_list[i]
            for i in selected
            if isinstance(i, int) and 0 <= i < len(pts_list)
        )
        score = max(0.0, raw)
        return ScoreResult(
            points_awarded=score,
            is_correct=(score >= question.points_value and question.points_value > 0),
        )

    if question.type == "numeric_estimate":
        rules = question.answer_data
        value = answer_data.get("value")
        if not isinstance(value, (int, float)):
            return ScoreResult(points_awarded=0, is_correct=False)
        distance = abs(value - rules.get("correctValue", 0))
        return score_by_distance(
            distance,
            rules.get("fullCreditTolerance", 0),
            rules.get("partialCreditTolerance", 0),
            rules.get("partialCreditRatio", 0),
            question.points_value,
        )

    if question.type == "click_region":
        rules = question.answer_data
        x, y = answer_data.get("x"), answer_data.get("y")
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            return ScoreResult(points_awarded=0, is_correct=False)
        target = rules.get("target", {})
        distance = math.dist((x, y), (target.get("x", 0), target.get("y", 0)))
        return score_by_distance(
            distance,
            rules.get("fullCreditRadius", 0),
            rules.get("partialCreditRadius", 0),
            rules.get("partialCreditRatio", 0),
            question.points_value,
        )

    return ScoreResult(points_awarded=0, is_correct=False)


async def record_answer(
    db: AsyncSession,
    redis: Redis,
    session_id: str,
    user_id: str,
    question: Question,
    answer_data: dict,
    answer_time_ms: int | None,
) -> ScoreResult:
    """
    Score an answer, write it to MySQL immediately, and update Redis score.
    Returns the score result.
    """
    result = calculate_score(question, answer_data)

    # Persist to MySQL immediately (per-question persistence guarantee)
    score_row = SessionScore(
        session_id=session_id,
        user_id=user_id,
        question_id=question.id,
        points_awarded=result.points_awarded,
        answer_time_ms=answer_time_ms,
        is_correct=result.is_correct,
        answer_data=answer_data or None,
    )
    db.add(score_row)
    await db.flush()

    # Update Redis running score and answered set
    await state.update_player_score(redis, session_id, user_id, result.points_awarded)
    await state.mark_answered(redis, session_id, question.id, user_id)

    # Increment per-option distribution counter for the results bar chart
    dist_key: str | None = None
    if question.type == "multiple_choice":
        idx = answer_data.get("selectedIndex")
        if idx is not None:
            dist_key = str(idx)
    elif question.type == "true_false":
        val = answer_data.get("selectedValue")
        if val is not None:
            dist_key = "true" if val else "false"
    elif question.type == "fill_in_the_blank":
        text = " ".join((answer_data.get("text") or "").lower().split())
        if text:
            dist_key = text
    elif question.type == "multi_select":
        indices = answer_data.get("selectedIndices")
        if isinstance(indices, list):
            for idx in indices:
                if isinstance(idx, int):
                    await state.increment_answer_dist(
                        redis, session_id, question.id, str(idx)
                    )
    elif question.type == "numeric_estimate":
        value = answer_data.get("value")
        if isinstance(value, (int, float)):
            dist_key = str(value)
    elif question.type == "click_region":
        x, y = answer_data.get("x"), answer_data.get("y")
        if isinstance(x, (int, float)) and isinstance(y, (int, float)):
            if question.grading_type == "ACCURACY":
                rules = question.answer_data
                target = rules.get("target", {})
                distance = math.dist((x, y), (target.get("x", 0), target.get("y", 0)))
                tier = credit_tier(
                    distance,
                    rules.get("fullCreditRadius", 0),
                    rules.get("partialCreditRadius", 0),
                )
            else:
                # COMPLETENESS: no target to score against — every tap is equally "correct",
                # so don't compute a tier that would default to "miss" via zeroed-out radii.
                tier = "any"
            dist_key = bucket_click_region(x, y, tier)
    if dist_key is not None:
        await state.increment_answer_dist(redis, session_id, question.id, dist_key)

    return result


# ---------------------------------------------------------------------------
# Leaderboard
# ---------------------------------------------------------------------------


async def get_leaderboard(db: AsyncSession, session_id: str) -> list[dict]:
    """
    Aggregate session_scores from MySQL to produce a leaderboard.
    Used for QUESTION_RESULTS and GAME_OVER broadcasts.
    """
    from sqlalchemy import func as sqlfunc

    rows = await db.execute(
        select(
            SessionScore.user_id,
            sqlfunc.sum(SessionScore.points_awarded).label("total_score"),
        )
        .where(SessionScore.session_id == session_id)
        .group_by(SessionScore.user_id)
        .order_by(sqlfunc.sum(SessionScore.points_awarded).desc())
    )
    return [{"user_id": r.user_id, "score": float(r.total_score or 0)} for r in rows]


async def get_player_question_summary(
    db: AsyncSession, session_id: str, user_id: str
) -> list[dict]:
    """
    Per-question breakdown for a single player — used in GAME_OVER payload.
    """
    rows = await db.execute(
        select(
            Question.id.label("question_id"),
            Question.prompt,
            Question.prompt_image,
            Question.points_value,
            Question.type.label("q_type"),
            Question.grading_type,
            Question.config,
            Question.answer_data.label("q_answer_data"),
            SessionScore.points_awarded,
            SessionScore.answer_time_ms,
            SessionScore.answer_data.label("player_answer"),
        )
        .join(GameSession, GameSession.game_id == Question.game_id)
        .outerjoin(
            SessionScore,
            (SessionScore.question_id == Question.id)
            & (SessionScore.session_id == session_id)
            & (SessionScore.user_id == user_id),
        )
        .where(GameSession.id == session_id)
        .order_by(Question.order_index)
    )

    result = []
    for r in rows:
        q_type = r.q_type
        grading_type = r.grading_type
        q_ans = r.q_answer_data or {}
        pts_val = r.points_value

        if grading_type == "COMPLETENESS":
            reveal: dict = {"type": "completeness"}
        elif q_type == "multiple_choice":
            pts = q_ans.get("answer_points", [])
            correct_indices = [i for i, p in enumerate(pts) if p >= pts_val]
            reveal = {"type": "multiple_choice", "correctIndices": correct_indices}
        elif q_type == "true_false":
            pts_map = q_ans.get("answer_points", {})
            correct_true = pts_map.get("true", 0) >= pts_val
            reveal = {"type": "true_false", "correctValue": correct_true}
        elif q_type == "fill_in_the_blank":
            reveal = {
                "type": "fill_in_the_blank",
                "acceptedAnswers": q_ans.get("acceptedAnswers", []),
                "editDistance": q_ans.get("editDistance", 0),
            }
        elif q_type == "multi_select":
            reveal = {
                "type": "multi_select",
                "answerPoints": q_ans.get("answer_points", []),
            }
        elif q_type == "numeric_estimate":
            reveal = {
                "type": "numeric_estimate",
                "correctValue": q_ans.get("correctValue"),
                "fullCreditTolerance": q_ans.get("fullCreditTolerance"),
                "partialCreditTolerance": q_ans.get("partialCreditTolerance"),
            }
        elif q_type == "click_region":
            reveal = {
                "type": "click_region",
                "target": q_ans.get("target"),
                "fullCreditRadius": q_ans.get("fullCreditRadius"),
                "partialCreditRadius": q_ans.get("partialCreditRadius"),
            }
        else:
            reveal = {}

        result.append(
            {
                "questionId": r.question_id,
                "prompt": r.prompt,
                "promptImage": r.prompt_image,
                "type": q_type,
                "gradingType": grading_type,
                "config": r.config or {},
                "pointsAwarded": r.points_awarded or 0,
                "maxPoints": pts_val,
                "answerTimeMs": r.answer_time_ms,
                "playerAnswer": r.player_answer,
                "answerReveal": reveal,
            }
        )

    return result


async def get_host_question_summary(
    db: AsyncSession, session_id: str, total_players: int
) -> list[dict]:
    """Per-question breakdown for the host game-over screen.
    Returns prompt, answer reveal, distribution, and correct/answered counts."""
    from collections import defaultdict

    rows = await db.execute(
        select(
            Question.id.label("question_id"),
            Question.order_index,
            Question.prompt,
            Question.prompt_image,
            Question.type.label("q_type"),
            Question.grading_type,
            Question.config,
            Question.answer_data.label("q_answer_data"),
            Question.points_value,
            SessionScore.user_id,
            SessionScore.points_awarded,
            SessionScore.answer_data.label("player_answer"),
            SessionScore.answer_time_ms,
            SessionScore.is_correct,
        )
        .join(GameSession, GameSession.game_id == Question.game_id)
        .outerjoin(
            SessionScore,
            (SessionScore.question_id == Question.id)
            & (SessionScore.session_id == session_id),
        )
        .where(GameSession.id == session_id)
        .order_by(Question.order_index)
    )

    questions_meta: dict[int, dict] = {}
    questions_order: list[int] = []
    scores_by_q: dict[int, list[dict]] = defaultdict(list)

    for r in rows:
        qid = r.question_id
        if qid not in questions_meta:
            questions_meta[qid] = {
                "order_index": r.order_index,
                "prompt": r.prompt,
                "prompt_image": r.prompt_image,
                "type": r.q_type,
                "grading_type": r.grading_type,
                "config": r.config or {},
                "answer_data": r.q_answer_data or {},
                "points_value": r.points_value,
            }
            questions_order.append(qid)
        if r.user_id is not None:
            scores_by_q[qid].append(
                {
                    "player_answer": r.player_answer,
                    "is_correct": bool(r.is_correct),
                    "answer_time_ms": r.answer_time_ms,
                }
            )

    result = []
    for qnum, qid in enumerate(questions_order, start=1):
        q = questions_meta[qid]
        scores = scores_by_q[qid]
        q_type = q["type"]
        q_ans = q["answer_data"]
        pts_val = q["points_value"]
        grading_type = q["grading_type"]

        if grading_type == "COMPLETENESS":
            reveal: dict = {"type": "completeness"}
        elif q_type == "multiple_choice":
            pts_list = q_ans.get("answer_points", [])
            reveal = {
                "type": "multiple_choice",
                "correctIndices": [i for i, p in enumerate(pts_list) if p >= pts_val],
            }
        elif q_type == "true_false":
            pts_map = q_ans.get("answer_points", {})
            reveal = {
                "type": "true_false",
                "correctValue": pts_map.get("true", 0) >= pts_val,
            }
        elif q_type == "fill_in_the_blank":
            reveal = {
                "type": "fill_in_the_blank",
                "acceptedAnswers": q_ans.get("acceptedAnswers", []),
                "editDistance": q_ans.get("editDistance", 0),
            }
        elif q_type == "multi_select":
            reveal = {
                "type": "multi_select",
                "answerPoints": q_ans.get("answer_points", []),
            }
        elif q_type == "numeric_estimate":
            reveal = {
                "type": "numeric_estimate",
                "correctValue": q_ans.get("correctValue"),
                "fullCreditTolerance": q_ans.get("fullCreditTolerance"),
                "partialCreditTolerance": q_ans.get("partialCreditTolerance"),
            }
        elif q_type == "click_region":
            reveal = {
                "type": "click_region",
                "target": q_ans.get("target"),
                "fullCreditRadius": q_ans.get("fullCreditRadius"),
                "partialCreditRadius": q_ans.get("partialCreditRadius"),
            }
        else:
            reveal = {}

        dist: dict[str, int] = {}
        correct_count = 0
        total_time = 0
        time_count = 0
        for s in scores:
            ans = s["player_answer"]
            if ans:
                if q_type == "multiple_choice":
                    idx = ans.get("selectedIndex")
                    if idx is not None:
                        k = str(idx)
                        dist[k] = dist.get(k, 0) + 1
                elif q_type == "true_false":
                    val = ans.get("selectedValue")
                    if val is not None:
                        k = "true" if val else "false"
                        dist[k] = dist.get(k, 0) + 1
                elif q_type == "fill_in_the_blank":
                    text = (ans.get("text") or "").strip().lower()
                    if text:
                        dist[text] = dist.get(text, 0) + 1
                elif q_type == "multi_select":
                    indices = ans.get("selectedIndices")
                    if isinstance(indices, list):
                        for idx in indices:
                            if isinstance(idx, int):
                                k = str(idx)
                                dist[k] = dist.get(k, 0) + 1
                elif q_type == "numeric_estimate":
                    value = ans.get("value")
                    if isinstance(value, (int, float)):
                        k = str(value)
                        dist[k] = dist.get(k, 0) + 1
                elif q_type == "click_region":
                    x, y = ans.get("x"), ans.get("y")
                    if isinstance(x, (int, float)) and isinstance(y, (int, float)):
                        if grading_type == "ACCURACY":
                            target = q_ans.get("target", {})
                            distance = math.dist(
                                (x, y), (target.get("x", 0), target.get("y", 0))
                            )
                            tier = credit_tier(
                                distance,
                                q_ans.get("fullCreditRadius", 0),
                                q_ans.get("partialCreditRadius", 0),
                            )
                        else:
                            # COMPLETENESS: no target to score against — see the matching
                            # comment in record_answer for why this can't default to 0/0 radii.
                            tier = "any"
                        k = bucket_click_region(x, y, tier)
                        dist[k] = dist.get(k, 0) + 1
            if s["is_correct"]:
                correct_count += 1
            if s["answer_time_ms"] is not None:
                total_time += s["answer_time_ms"]
                time_count += 1

        result.append(
            {
                "questionId": qid,
                "questionNumber": qnum,
                "prompt": q["prompt"],
                "promptImage": q["prompt_image"],
                "type": q_type,
                "gradingType": grading_type,
                "config": q["config"],
                "pointsValue": pts_val,
                "answerReveal": reveal,
                "answerDistribution": dist,
                "totalAnswered": len(scores),
                "totalPlayers": total_players,
                "correctCount": correct_count,
                "avgAnswerTimeMs": round(total_time / time_count)
                if time_count
                else None,
            }
        )

    return result
