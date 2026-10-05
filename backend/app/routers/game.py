from __future__ import annotations

import io
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..common.dependencies import get_current_user, require_user
from ..common.exceptions import NotFoundError
from ..config import settings
from ..database import get_db
from ..models.course import Course, CourseRoster, UserCourseAccess
from ..models.game import Game, Question
from ..models.session import GameSession, SessionScore
from ..models.user import User
from ..redis_client import get_redis
from ..schemas.admin import (
    GameCreate,
    GameResponse,
    GameUpdate,
    QuestionCreate,
    QuestionReorder,
    QuestionResponse,
    QuestionUpdate,
    RosterEntryPatch,
    RosterEntryResponse,
    RosterImportPayload,
    RosterUploadResult,
)
from ..schemas.game import (
    MyCourseItem,
    MySessionItem,
    RoomCreateRequest,
    RoomCreateResponse,
    RoomInfoResponse,
)
from ..services import game_service
from ..services import state_service as state
from ..services.report_service import build_session_report

router = APIRouter(prefix="/game", tags=["game"])
logger = structlog.get_logger()


# ---------------------------------------------------------------------------
# Host resource discovery
# ---------------------------------------------------------------------------


@router.get("/my-courses", response_model=list[MyCourseItem])
async def my_courses(
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[dict]:
    """
    Returns courses the authenticated user can host.
    ADMIN sees all courses; USER sees courses with HOST role in user_course_access.
    """
    if user.role == "ADMIN":
        result = await db.execute(
            select(Course).order_by(Course.semester.desc(), Course.name)
        )
        return [
            {"id": c.id, "name": c.name, "semester": c.semester, "role": "HOST"}
            for c in result.scalars().all()
        ]

    result = await db.execute(
        select(Course, UserCourseAccess)
        .join(UserCourseAccess, UserCourseAccess.course_id == Course.id)
        .where(
            UserCourseAccess.user_id == user.id,
            UserCourseAccess.role == "HOST",
        )
        .order_by(Course.semester.desc(), Course.name)
    )
    return [
        {"id": c.id, "name": c.name, "semester": c.semester, "role": uca.role}
        for c, uca in result.all()
    ]


@router.get("/my-sessions", response_model=list[MySessionItem])
async def my_sessions(
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    status: str | None = Query(
        None, description="Filter by status (LOBBY, IN_PROGRESS, COMPLETED, ABANDONED)"
    ),
) -> list[dict]:
    """
    Returns the caller's own sessions (any status), newest first — personally scoped on
    host_user_id, same as the my-active-sessions route this replaces (see
    t4-ui-restructuring.md, "Session history: course-shared vs. personally scoped").
    """
    query = (
        select(GameSession)
        .where(GameSession.host_user_id == user.id)
        .order_by(GameSession.created_at.desc())
    )
    if status:
        query = query.where(GameSession.status == status)
    result = await db.execute(query)
    sessions = result.scalars().all()

    rows = []
    for s in sessions:
        game = await db.get(Game, s.game_id)
        course = await db.get(Course, s.course_id)
        rows.append(
            {
                "session_id": s.id,
                "room_code": s.room_code,
                "status": s.status,
                "game_title": game.title if game else "Unknown",
                "course_name": course.name if course else "Unknown",
                "course_semester": course.semester if course else "",
            }
        )
    return rows


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(
    session_id: str,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    redis=Depends(get_redis),
) -> None:
    """Permanently delete a session and all associated scores. Host or admin only."""
    session = await db.get(GameSession, session_id)
    if not session:
        raise NotFoundError(f"Session {session_id} not found")

    if user.role != "ADMIN" and session.host_user_id != user.id:
        from ..common.exceptions import ForbiddenError

        raise ForbiddenError("Only the session host can delete this session")

    # Wipe Redis state (room key, player keys, question key, answered sets, dist hashes)
    await state.delete_room_state(redis, session.room_code, session_id)

    # Delete from MySQL — cascade="all, delete-orphan" removes session_scores automatically
    await db.delete(session)
    await db.commit()

    logger.info("session_deleted", session_id=session_id, deleted_by=user.id)


# ---------------------------------------------------------------------------
# Game management (host-scoped mirror of admin's game CRUD — see
# t4-ui-restructuring.md "Proposed contract"). Course-based access, via
# game_service.assert_host_can_use_course: ADMIN passes unconditionally (after
# confirming the course exists), a USER needs HOST role on the game's course.
# Listing is shared visibility — every game in every course the caller HOSTs,
# not just games that caller personally created.
# ---------------------------------------------------------------------------


async def require_game_host(
    game_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    """require_user plus HOST access to the path's game, as a dependency.

    For routes that take a JSON body: FastAPI validates the body only after
    dependencies resolve, so checking access here (rather than in the handler or
    service) means an outsider gets 403, not a 422 that reveals the body's
    validation rules (e.g. image constraints). The service-layer checks stay as
    they are; this one only fixes the ordering.
    """
    await game_service.assert_host_can_use_game(db, user, game_id)
    return user


@router.get("/games", response_model=list[GameResponse])
async def list_games(
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[Game]:
    if user.role == "ADMIN":
        result = await db.execute(select(Game).order_by(Game.title))
        return result.scalars().all()

    result = await db.execute(
        select(Game)
        .join(UserCourseAccess, UserCourseAccess.course_id == Game.course_id)
        .where(
            UserCourseAccess.user_id == user.id,
            UserCourseAccess.role == "HOST",
        )
        .order_by(Game.title)
    )
    return result.scalars().all()


@router.post("/games", response_model=GameResponse, status_code=201)
async def create_game(
    body: GameCreate,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Game:
    await game_service.assert_host_can_use_course(db, user, body.course_id)
    game = Game(
        title=body.title,
        description=body.description,
        max_players=body.max_players,
        course_id=body.course_id,
    )
    db.add(game)
    await db.flush()
    await db.refresh(game)
    await db.commit()
    logger.info("game_created", game_id=game.id, title=body.title, host_id=user.id)
    return game


@router.get("/games/{game_id}", response_model=GameResponse)
async def get_game(
    game_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Game:
    game = await db.get(Game, game_id)
    if not game:
        raise NotFoundError(f"Game {game_id} not found")
    await game_service.assert_host_can_use_course(db, user, game.course_id)
    return game


@router.put("/games/{game_id}", response_model=GameResponse)
async def update_game(
    game_id: int,
    body: GameUpdate,
    user: Annotated[User, Depends(require_game_host)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Game:
    game = await db.get(Game, game_id)
    if not game:
        raise NotFoundError(f"Game {game_id} not found")
    await game_service.assert_host_can_use_course(db, user, game.course_id)
    if body.course_id is not None and body.course_id != game.course_id:
        await game_service.assert_host_can_use_course(db, user, body.course_id)

    if body.title is not None:
        game.title = body.title
    if body.description is not None:
        game.description = body.description
    if body.max_players is not None:
        game.max_players = body.max_players
    if body.course_id is not None:
        game.course_id = body.course_id
    return game


@router.delete("/games/{game_id}", status_code=204)
async def delete_game(
    game_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    game = await db.get(Game, game_id)
    if not game:
        raise NotFoundError(f"Game {game_id} not found")
    await game_service.assert_host_can_use_course(db, user, game.course_id)

    # Same session/score cleanup as admin.delete_game — game_sessions.game_id is
    # NOT NULL so SQLAlchemy's default SET-NULL cascade would fail without this.
    from sqlalchemy import delete as sa_delete, select as sa_select

    session_ids = (
        (
            await db.execute(
                sa_select(GameSession.id).where(GameSession.game_id == game_id)
            )
        )
        .scalars()
        .all()
    )
    if session_ids:
        await db.execute(
            sa_delete(SessionScore).where(SessionScore.session_id.in_(session_ids))
        )
    await db.execute(sa_delete(GameSession).where(GameSession.game_id == game_id))
    await db.delete(game)


@router.post("/games/import", status_code=201)
async def import_game(
    file: Annotated[UploadFile, File(description="buzzer/game JSON bundle")],
    course_id: Annotated[int, Form(...)],
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> dict:
    raw = await file.read()
    try:
        game = await game_service.import_game_bundle(db, user, raw, course_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"game_id": game.id}


# ---------------------------------------------------------------------------
# Question management (host-scoped mirror of admin's question CRUD). Same
# course-based auth as the games routes above, delegated to game_service —
# see import_game_bundle's docstring for why the check lives there and not
# here.
# ---------------------------------------------------------------------------


@router.get("/games/{game_id}/questions", response_model=list[QuestionResponse])
async def list_game_questions(
    game_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[Question]:
    return await game_service.list_questions(db, user, game_id)


@router.post(
    "/games/{game_id}/questions", response_model=QuestionResponse, status_code=201
)
async def create_game_question(
    game_id: int,
    body: QuestionCreate,
    user: Annotated[User, Depends(require_game_host)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Question:
    return await game_service.create_question(db, user, game_id, body)


@router.put("/games/{game_id}/questions/{question_id}", response_model=QuestionResponse)
async def update_game_question(
    game_id: int,
    question_id: int,
    body: QuestionUpdate,
    user: Annotated[User, Depends(require_game_host)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Question:
    try:
        return await game_service.update_question(db, user, game_id, question_id, body)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.delete("/games/{game_id}/questions/{question_id}", status_code=204)
async def delete_game_question(
    game_id: int,
    question_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    await game_service.delete_question(db, user, game_id, question_id)


@router.post("/games/{game_id}/questions/reorder", status_code=204)
async def reorder_game_questions(
    game_id: int,
    body: QuestionReorder,
    user: Annotated[User, Depends(require_game_host)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    await game_service.reorder_questions(db, user, game_id, body.order)


@router.get("/games/{game_id}/export")
async def export_game(
    game_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> StreamingResponse:
    filename, content = await game_service.export_game_bundle(db, user, game_id)
    return StreamingResponse(
        io.BytesIO(content),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Roster management (host-scoped mirror of admin's roster CRUD). Same
# course-based auth as the routes above — a roster entry is looked up by
# (roster_id, course_id) together, so an entry belonging to a different
# course 404s even for a caller who does host that other course.
# ---------------------------------------------------------------------------


@router.get("/courses/{course_id}/roster", response_model=list[RosterEntryResponse])
async def list_course_roster(
    course_id: int,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[CourseRoster]:
    return await game_service.list_roster(db, user, course_id)


@router.post("/courses/{course_id}/roster/import", response_model=RosterUploadResult)
async def import_course_roster_rows(
    course_id: int,
    payload: RosterImportPayload,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RosterUploadResult:
    rows = [
        {"netid": r.netid, "full_name": r.full_name, "email": r.email}
        for r in payload.rows
    ]
    return await game_service.import_roster_rows(db, user, course_id, rows)


@router.patch(
    "/courses/{course_id}/roster/{roster_id}", response_model=RosterEntryResponse
)
async def patch_course_roster_entry(
    course_id: int,
    roster_id: int,
    body: RosterEntryPatch,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CourseRoster:
    return await game_service.patch_roster_entry(db, user, course_id, roster_id, body)


# ---------------------------------------------------------------------------
# Room management
# ---------------------------------------------------------------------------


@router.post("/rooms", response_model=RoomCreateResponse, status_code=201)
async def create_room(
    body: RoomCreateRequest,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    redis=Depends(get_redis),
) -> dict:
    session = await game_service.create_room(
        db=db,
        redis=redis,
        host=user,
        game_id=body.game_id,
        course_id=body.course_id,
        max_rooms=settings.MAX_ROOMS,
    )
    return {"room_code": session.room_code, "session_id": session.id}


@router.get("/rooms/{room_code}/ping")
async def ping_room(
    room_code: str,
    redis=Depends(get_redis),
) -> dict:
    """Public endpoint — no auth required. Confirms a room is joinable."""
    from ..services.state_service import get_room_state
    from ..common.exceptions import NotFoundError as _NF, ConflictError as _CE

    state = await get_room_state(redis, room_code.upper())
    if not state:
        raise _NF(f"Room '{room_code}' not found")
    if state.get("status") not in ("LOBBY", "IN_PROGRESS"):
        raise _CE("This game has already ended")
    return {"status": state.get("status")}


@router.get("/rooms/{room_code}", response_model=RoomInfoResponse)
async def get_room(
    room_code: str,
    _: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    redis=Depends(get_redis),
) -> dict:
    """Get session metadata for reconnection. Any authenticated user can call this."""
    session, _ = await game_service.get_session_by_code(db, redis, room_code.upper())

    # Fetch related records for the response
    game = await db.get(Game, session.game_id)
    course = await db.get(Course, session.course_id)

    q_count_result = await db.execute(
        select(Question).where(Question.game_id == session.game_id)
    )
    question_count = len(q_count_result.scalars().all())

    return {
        "session_id": session.id,
        "room_code": session.room_code,
        "status": session.status,
        "game_title": game.title if game else "Unknown",
        "course_id": session.course_id,
        "course_name": course.name if course else "Unknown",
        "course_semester": course.semester if course else "",
        "question_count": question_count,
    }


# ---------------------------------------------------------------------------
# Post-game guest reconciliation (host-facing)
# ---------------------------------------------------------------------------


@router.get("/sessions/{session_id}/guests")
async def list_session_guests(
    session_id: str,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[dict]:
    """List unmerged guest players from a completed session."""
    from ..models.session import SessionScore
    from ..models.user import User as UserModel

    session = await db.get(GameSession, session_id)
    if not session:
        raise NotFoundError(f"Session {session_id} not found")

    # Only the session host or an admin can see this
    if user.role != "ADMIN" and session.host_user_id != user.id:
        from ..common.exceptions import ForbiddenError

        raise ForbiddenError("Only the session host can view guest players")

    result = await db.execute(
        select(UserModel)
        .join(SessionScore, SessionScore.user_id == UserModel.id)
        .where(
            SessionScore.session_id == session_id,
            UserModel.role == "GUEST",
        )
        .distinct()
    )
    guests = result.scalars().all()
    return [
        {
            "id": g.id,
            "display_name": g.display_name,
            "email": g.email,
        }
        for g in guests
    ]


@router.post("/sessions/{session_id}/merge-guest", status_code=204)
async def merge_guest_for_session(
    session_id: str,
    body: dict,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Host-initiated guest merge. Delegates to the same logic as the admin endpoint."""
    from ..models.session import SessionScore
    from ..models.user import User as UserModel

    session = await db.get(GameSession, session_id)
    if not session:
        raise NotFoundError(f"Session {session_id} not found")
    if user.role != "ADMIN" and session.host_user_id != user.id:
        from ..common.exceptions import ForbiddenError

        raise ForbiddenError("Only the session host can merge guest players")

    guest_user_id: str = body.get("guest_user_id", "")
    target_netid: str = body.get("target_netid", "")

    if not guest_user_id or not target_netid:
        from ..common.exceptions import ConflictError

        raise ConflictError("guest_user_id and target_netid are required")

    guest = await db.get(UserModel, guest_user_id)
    if not guest or guest.role != "GUEST":
        raise NotFoundError(f"Guest user {guest_user_id} not found")

    real_result = await db.execute(
        select(UserModel).where(UserModel.netid == target_netid.lower())
    )
    real_user = real_result.scalar_one_or_none()
    if not real_user:
        raise NotFoundError(f"No user with netid '{target_netid}' found")

    scores_result = await db.execute(
        select(SessionScore).where(SessionScore.user_id == guest_user_id)
    )
    for score in scores_result.scalars().all():
        score.user_id = real_user.id

    await db.delete(guest)
    logger.info(
        "guest_merged_by_host",
        guest_id=guest_user_id,
        real_user_id=real_user.id,
        session_id=session_id,
    )


# ---------------------------------------------------------------------------
# Session score export
# ---------------------------------------------------------------------------


@router.get("/sessions/{session_id}/export")
async def export_session_scores(
    session_id: str,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> StreamingResponse:
    """Download session scores as a CSV. Accessible by the session host or an admin."""
    session = await db.get(GameSession, session_id)
    if not session:
        raise NotFoundError(f"Session {session_id} not found")

    if user.role != "ADMIN" and session.host_user_id != user.id:
        from ..common.exceptions import ForbiddenError

        raise ForbiddenError("Only the session host can export scores")

    from ..services.export_service import build_session_csv

    filename, content = await build_session_csv(db, session_id)

    return StreamingResponse(
        iter([content]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/sessions/{session_id}/report")
async def session_report(
    session_id: str,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Download a standalone HTML report for a session (aggregate stats, no PII).
    Mirrors admin.session_report; accessible by the session host or an admin — same
    check export_session_scores above already uses."""
    session = await db.get(GameSession, session_id)
    if not session:
        raise NotFoundError(f"Session {session_id} not found")

    if user.role != "ADMIN" and session.host_user_id != user.id:
        from ..common.exceptions import ForbiddenError

        raise ForbiddenError("Only the session host can view this report")

    filename, content = await build_session_report(db, session_id)
    return Response(
        content=content,
        media_type="text/html",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
