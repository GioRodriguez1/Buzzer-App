"""
Integration tests for T4 host capabilities and T7 host authoring, run against
the live Docker stack (MySQL + Redis).

Covers, through the host-scoped API (/api/game) with non-admin HOST users:
  - session downloads: the scores CSV and the summary HTML report of a real,
    finished game, including T7 partial credit reaching the export
  - download access control: no token, a guest player, a same-course co-host
    who did not host the session, and an unknown session
  - game management end to end: create, author numeric_estimate /
    click_region, shared visibility within a course, reorder (invalid and
    valid), export -> import with every T7 scoring parameter intact, delete
  - updates to the T7 types get the same structural validation as create
  - roster management: import, deactivate via re-import, rename
  - a HOST of another course is denied everything course-scoped

Design and rationale: docs/plans/t5-integration-testing.md.
T8 (images) is covered by test_image_questions.py and is not repeated here.
"""

from __future__ import annotations

import asyncio
import base64
import csv
import io
import json
import logging
import re
import uuid

import httpx
import pytest

from .conftest import _admin_headers, create_course, create_host_user
from .engine.orchestrator import run_game
from .engine.scoring import GameScenario, PlayerScript, QuestionSpec

logger = logging.getLogger(__name__)

# The backend only checks that image data decodes as base64 and fits the size cap.
_IMAGE = {
    "data": base64.b64encode(b"t5-fake-png").decode(),
    "contentType": "image/png",
}

# Same answer_data as scenarios/all_question_types.py NUM_ACCURACY / CLICK_ACCURACY,
# whose scoring is already exercised by test_game_flow.py. Prompts are plain ASCII
# with no <, >, & or quotes: they're bleach-sanitized and embedded in the report HTML.
_NUM_Q = {
    "type": "numeric_estimate",
    "grading_type": "ACCURACY",
    "prompt": "In what year did Apollo 11 land on the Moon?",
    "config": {"unit": ""},
    "answer_data": {
        "correctValue": 1969,
        "fullCreditTolerance": 0,
        "partialCreditTolerance": 3,
        "partialCreditRatio": 0.5,
    },
    "points_value": 1000,
}

_CLICK_Q = {
    "type": "click_region",
    "grading_type": "ACCURACY",
    "prompt": "Tap the target.",
    "config": {"image": _IMAGE},
    "answer_data": {
        "target": {"x": 0.42, "y": 0.3},
        "fullCreditRadius": 0.03,
        "partialCreditRadius": 0.08,
        "partialCreditRatio": 0.5,
    },
    "points_value": 1000,
}


def _spec(q: dict) -> QuestionSpec:
    return QuestionSpec(
        type=q["type"],
        grading_type=q["grading_type"],
        prompt=q["prompt"],
        config=q["config"],
        answer_data=q["answer_data"],
        points_value=q["points_value"],
    )


_DOWNLOADS_SCENARIO = GameScenario(
    name="t5_downloads",
    questions=[_spec(_NUM_Q), _spec(_CLICK_Q)],
    player_scripts=[
        # Guest A: full on both -> 1000 + 1000
        PlayerScript(responses=[{"value": 1969}, {"x": 0.42, "y": 0.3}]),
        # Guest B: distance 2 (partial, 500), then a miss (0)
        PlayerScript(responses=[{"value": 1971}, {"x": 0.9, "y": 0.9}]),
    ],
)


def _tag() -> str:
    return uuid.uuid4().hex[:8]


def _create_game(base_url: str, token: str, course_id: int, title: str) -> int:
    """Create a game through the host API (works for an admin token too)."""
    r = httpx.post(
        f"{base_url}/api/game/games",
        json={"title": f"{title} {_tag()}", "description": "", "course_id": course_id},
        headers=_admin_headers(token),
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create game failed ({r.status_code}): {r.text}"
    return r.json()["id"]


def _admin_create_game(
    base_url: str, admin_token: str, course_id: int, title: str
) -> int:
    r = httpx.post(
        f"{base_url}/api/admin/games",
        json={"title": f"{title} {_tag()}", "description": "", "course_id": course_id},
        headers=_admin_headers(admin_token),
        timeout=10.0,
    )
    assert r.status_code == 201, f"Admin create game failed ({r.status_code}): {r.text}"
    return r.json()["id"]


def _add_question(base_url: str, token: str, game_id: int, body: dict) -> int:
    r = httpx.post(
        f"{base_url}/api/game/games/{game_id}/questions",
        json=body,
        headers=_admin_headers(token),
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create question failed ({r.status_code}): {r.text}"
    return r.json()["id"]


def _questions(base_url: str, token: str, game_id: int) -> list[dict]:
    """A game's questions via the host API, sorted by order_index."""
    r = httpx.get(
        f"{base_url}/api/game/games/{game_id}/questions",
        headers=_admin_headers(token),
        timeout=10.0,
    )
    assert r.status_code == 200, f"List questions failed ({r.status_code}): {r.text}"
    return sorted(r.json(), key=lambda q: q["order_index"])


def _admin_delete_games(base_url: str, admin_token: str, game_ids: list[int]) -> None:
    """Cleanup only: delete each game, ignoring status (404 if already deleted)."""
    for gid in game_ids:
        try:
            httpx.delete(
                f"{base_url}/api/admin/games/{gid}",
                headers=_admin_headers(admin_token),
                timeout=10.0,
            )
        except Exception as exc:  # noqa: BLE001 — cleanup must never raise
            logger.warning("Cleanup: deleting game %s failed: %s", gid, exc)


def _roster(base_url: str, token: str, course_id: int) -> list[dict]:
    r = httpx.get(
        f"{base_url}/api/game/courses/{course_id}/roster",
        headers=_admin_headers(token),
        timeout=10.0,
    )
    assert r.status_code == 200, f"List roster failed ({r.status_code}): {r.text}"
    return r.json()


def _roster_row(netid: str, full_name: str) -> dict:
    return {"netid": netid, "full_name": full_name, "email": f"{netid}@example.com"}


# ---------------------------------------------------------------------------
# Shared fixture: one real, finished session hosted by a non-admin host
# ---------------------------------------------------------------------------


@pytest.fixture(scope="module")
def completed_session(base_url, admin_token):
    """
    A course, a host and a co-host (both HOST of it), a game with _NUM_Q and
    _CLICK_Q created by the host, and one full game played by two guests.

    Synchronous on purpose: run_game is driven with asyncio.run, which avoids
    pytest-asyncio loop-scope rules for module-scoped async fixtures.

    Setup and yield share one try/finally, so whatever was created is cleaned
    up even if setup fails part-way (including run_game failing mid-game).
    """
    admin_h = _admin_headers(admin_token)
    session_id = None
    game_id = None
    host_user_id = None
    cohost_user_id = None

    try:
        course_id = create_course(base_url, admin_token, "T5 Downloads")

        host_user_id, host_token = create_host_user(base_url, admin_token, [course_id])
        cohost_user_id, cohost_token = create_host_user(
            base_url, admin_token, [course_id]
        )

        game_id = _create_game(base_url, host_token, course_id, "T5 Downloads")
        _add_question(base_url, host_token, game_id, _NUM_Q)
        _add_question(base_url, host_token, game_id, _CLICK_Q)

        r = httpx.post(
            f"{base_url}/api/game/rooms",
            json={"course_id": course_id, "game_id": game_id},
            headers=_admin_headers(host_token),
            timeout=10.0,
        )
        assert r.status_code == 201, (
            f"completed_session: create room failed ({r.status_code}): {r.text}"
        )
        room_code = r.json()["room_code"]
        session_id = r.json()["session_id"]

        tag = _tag()
        guests = []
        for letter in ("A", "B"):
            name = f"T5Guest{letter}-{tag}"
            email = f"t5guest{letter.lower()}.{tag}@example.com"
            r = httpx.post(
                f"{base_url}/api/auth/guest",
                json={"display_name": name, "email": email, "room_code": room_code},
                timeout=10.0,
            )
            assert r.status_code == 200, (
                f"completed_session: guest {letter} failed ({r.status_code}): {r.text}"
            )
            guests.append(
                {"name": name, "email": email, "token": r.json()["access_token"]}
            )

        asyncio.run(
            run_game(
                base_url=base_url,
                host_token=host_token,
                player_tokens=[g["token"] for g in guests],
                room_code=room_code,
                scenario=_DOWNLOADS_SCENARIO,
            )
        )

        r = httpx.get(
            f"{base_url}/api/game/rooms/{room_code}",
            headers=_admin_headers(host_token),
            timeout=10.0,
        )
        assert r.status_code == 200, (
            f"completed_session: room info failed ({r.status_code}): {r.text}"
        )
        assert r.json()["status"] == "COMPLETED", (
            f"completed_session: game did not complete: {r.text}"
        )

        yield {
            "session_id": session_id,
            "room_code": room_code,
            "course_id": course_id,
            "game_id": game_id,
            "host_token": host_token,
            "cohost_token": cohost_token,
            "guests": guests,
            "prompts": [_NUM_Q["prompt"], _CLICK_Q["prompt"]],
        }

    finally:
        # The session delete is the only route that clears the room's Redis keys.
        steps = []
        if session_id is not None:
            steps.append(("delete session", f"/api/game/sessions/{session_id}"))
        if game_id is not None:
            steps.append(("delete game", f"/api/admin/games/{game_id}"))
        if host_user_id is not None:
            steps.append(("delete host", f"/api/admin/users/{host_user_id}"))
        if cohost_user_id is not None:
            steps.append(("delete cohost", f"/api/admin/users/{cohost_user_id}"))
        for step, path in steps:
            try:
                httpx.delete(f"{base_url}{path}", headers=admin_h, timeout=10.0)
            except Exception as exc:  # noqa: BLE001 — cleanup must never raise
                logger.warning("completed_session cleanup (%s) failed: %s", step, exc)


# ---------------------------------------------------------------------------
# Test 1 — host downloads a completed session
# ---------------------------------------------------------------------------


def test_host_downloads_completed_session(completed_session, base_url):
    s = completed_session
    headers = _admin_headers(s["host_token"])
    guest_a, guest_b = s["guests"]

    # --- Scores CSV ---
    r = httpx.get(
        f"{base_url}/api/game/sessions/{s['session_id']}/export",
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 200, f"CSV export failed ({r.status_code}): {r.text}"
    assert r.headers["content-type"].startswith("text/csv"), r.headers
    assert "attachment" in r.headers["content-disposition"], r.headers

    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[0] == ["Player", "Q1", "Q2", "Total"], r.text
    data = rows[1:]
    assert len(data) == 2, r.text
    by_player = {row[0]: [float(c) for c in row[1:]] for row in data}
    # Hard-coded, not computed with engine/scoring.py, so a bug shared by the
    # engine and the backend can't agree with itself.
    assert by_player.get(guest_a["name"]) == [1000.0, 1000.0, 2000.0], r.text
    assert by_player.get(guest_b["name"]) == [500.0, 0.0, 500.0], r.text

    # --- Summary HTML ---
    r = httpx.get(
        f"{base_url}/api/game/sessions/{s['session_id']}/report",
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 200, f"Report failed ({r.status_code}): {r.text}"
    assert r.headers["content-type"].startswith("text/html"), r.headers
    body = r.text
    for prompt in s["prompts"]:
        assert prompt in body, f"Prompt {prompt!r} missing from report"
    # report_service renders "{answered} / {total} answered" with narrow no-break
    # spaces (U+202F) around the slash, so match any whitespace there.
    assert re.search(r"2\s/\s2 answered", body), "Expected '2 / 2 answered' in report"
    # "aggregate stats, no PII"
    for g in s["guests"]:
        assert g["name"] not in body, f"Guest name {g['name']!r} leaked into report"
        assert g["email"] not in body, f"Guest email {g['email']!r} leaked into report"


# ---------------------------------------------------------------------------
# Test 2 — download access control
# ---------------------------------------------------------------------------

_DENIAL_CASES = [
    (endpoint, caller)
    for endpoint in ("export", "report")
    for caller in ("no-token", "guest-player", "same-course-cohost", "unknown-session")
]


def _semantic(endpoint: str, body: str, prompts: list[str]):
    """Reduce a download to content that is deterministic between requests
    (the report footer has a timestamp; neither builder orders scores)."""
    if endpoint == "export":
        rows = list(csv.reader(io.StringIO(body)))
        return rows[0], {row[0]: tuple(float(c) for c in row[1:]) for row in rows[1:]}
    q_stats = re.findall(r'<div class="q-stats">(.*?)</div>', body)
    stat_values = re.findall(r'<div class="stat-value">(.*?)</div>', body)
    assert len(q_stats) == 2, f"Expected 2 q-stats, got {q_stats}"
    assert len(stat_values) == 4, f"Expected 4 stat-values, got {stat_values}"
    return tuple(q_stats), tuple(stat_values), tuple(p in body for p in prompts)


@pytest.mark.parametrize(
    "endpoint,caller",
    _DENIAL_CASES,
    ids=[f"{e}-{c}" for e, c in _DENIAL_CASES],
)
def test_session_downloads_denied(completed_session, base_url, endpoint, caller):
    s = completed_session
    host_h = _admin_headers(s["host_token"])

    def host_download() -> str:
        r = httpx.get(
            f"{base_url}/api/game/sessions/{s['session_id']}/{endpoint}",
            headers=host_h,
            timeout=10.0,
        )
        assert r.status_code == 200, f"Host download failed ({r.status_code}): {r.text}"
        return r.text

    session_id = s["session_id"]
    if caller == "no-token":
        headers, expected = {}, 401
    elif caller == "guest-player":
        headers, expected = _admin_headers(s["guests"][0]["token"]), 403
    elif caller == "same-course-cohost":
        headers, expected = _admin_headers(s["cohost_token"]), 403
    else:  # unknown-session
        headers, expected = host_h, 404
        session_id = str(uuid.uuid4())

    before = None
    if caller == "same-course-cohost":
        before = _semantic(endpoint, host_download(), s["prompts"])

    r = httpx.get(
        f"{base_url}/api/game/sessions/{session_id}/{endpoint}",
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == expected, (
        f"{caller} on {endpoint}: expected {expected}, got {r.status_code}: {r.text}"
    )

    if expected != 404:
        assert "Player,Q1" not in r.text, f"CSV data leaked with the error: {r.text}"
        for prompt in s["prompts"]:
            assert prompt not in r.text, f"Report data leaked with the error: {r.text}"

    if caller == "same-course-cohost":
        after = _semantic(endpoint, host_download(), s["prompts"])
        assert after == before, "Denied co-host request changed the host's download"


# ---------------------------------------------------------------------------
# Test 3 — host manages a game end to end (T4 + T7 authoring/export/import)
# ---------------------------------------------------------------------------


def test_host_manages_game_end_to_end(base_url, admin_token, make_host):
    course_id = create_course(base_url, admin_token, "T5 Games")
    host = make_host(course_id)
    peer = make_host(course_id)
    host_h = _admin_headers(host)
    created_game_ids: list[int] = []

    try:
        # 1. Create
        r = httpx.post(
            f"{base_url}/api/game/games",
            json={
                "title": f"T5 Game {_tag()}",
                "description": "",
                "course_id": course_id,
            },
            headers=host_h,
            timeout=10.0,
        )
        assert r.status_code == 201, f"Create game failed ({r.status_code}): {r.text}"
        game_id = r.json()["id"]
        created_game_ids.append(game_id)
        assert r.json()["course_id"] == course_id, r.text

        # 2. Author the T7 types
        num_id = _add_question(base_url, host, game_id, _NUM_Q)
        click_id = _add_question(base_url, host, game_id, _CLICK_Q)

        # 2b. Edit scoring: widen the partial-credit tolerance. The edited value
        #     also flows through the export -> import round-trip in step 8.
        edited_answer_data = {**_NUM_Q["answer_data"], "partialCreditTolerance": 5}
        r = httpx.put(
            f"{base_url}/api/game/games/{game_id}/questions/{num_id}",
            json={"answer_data": edited_answer_data},
            headers=host_h,
            timeout=10.0,
        )
        assert r.status_code == 200, f"Edit scoring failed ({r.status_code}): {r.text}"
        assert r.json()["answer_data"] == edited_answer_data, r.text
        stored = next(
            q for q in _questions(base_url, host, game_id) if q["id"] == num_id
        )
        assert stored["answer_data"] == edited_answer_data, (
            f"Scoring edit not persisted: {stored['answer_data']!r}"
        )

        # 3. Shared visibility: a second host of the course sees it
        r = httpx.get(
            f"{base_url}/api/game/games", headers=_admin_headers(peer), timeout=10.0
        )
        assert r.status_code == 200, f"Peer list failed ({r.status_code}): {r.text}"
        assert game_id in [g["id"] for g in r.json()], r.text

        # 4. Invalid (incomplete) reorder -> 409, order unchanged
        r = httpx.post(
            f"{base_url}/api/game/games/{game_id}/questions/reorder",
            json={"order": [num_id]},
            headers=host_h,
            timeout=10.0,
        )
        assert r.status_code == 409, f"Expected 409, got {r.status_code}: {r.text}"
        assert [q["id"] for q in _questions(base_url, host, game_id)] == [
            num_id,
            click_id,
        ]

        # 5. Valid reorder
        r = httpx.post(
            f"{base_url}/api/game/games/{game_id}/questions/reorder",
            json={"order": [click_id, num_id]},
            headers=host_h,
            timeout=10.0,
        )
        assert r.status_code == 204, f"Reorder failed ({r.status_code}): {r.text}"
        originals = _questions(base_url, host, game_id)
        assert [q["id"] for q in originals] == [click_id, num_id]

        # 6. Export
        r = httpx.get(
            f"{base_url}/api/game/games/{game_id}/export", headers=host_h, timeout=10.0
        )
        assert r.status_code == 200, f"Export failed ({r.status_code}): {r.text}"
        bundle = r.json()
        assert bundle["format"] == "buzzer/game", r.text
        assert [q["type"] for q in bundle["questions"]] == [
            "click_region",
            "numeric_estimate",
        ], r.text

        # 7. Import
        r = httpx.post(
            f"{base_url}/api/game/games/import",
            files={"file": ("export.json", json.dumps(bundle), "application/json")},
            data={"course_id": course_id},
            headers=host_h,
            timeout=10.0,
        )
        assert r.status_code == 201, f"Import failed ({r.status_code}): {r.text}"
        imported_id = r.json()["game_id"]
        created_game_ids.append(imported_id)

        # 8. Round-trip: every scoring parameter survives
        imported = _questions(base_url, host, imported_id)
        assert len(imported) == len(originals)
        for orig, new in zip(originals, imported):
            for field in ("type", "grading_type", "config", "answer_data"):
                assert new[field] == orig[field], (
                    f"{field} changed on import: {orig[field]!r} -> {new[field]!r}"
                )

        # 9. Delete both as the host
        for gid in (imported_id, game_id):
            r = httpx.delete(
                f"{base_url}/api/game/games/{gid}", headers=host_h, timeout=10.0
            )
            assert r.status_code == 204, (
                f"Delete {gid} failed ({r.status_code}): {r.text}"
            )
        r = httpx.get(f"{base_url}/api/game/games", headers=host_h, timeout=10.0)
        assert r.status_code == 200, r.text
        remaining = {g["id"] for g in r.json()}
        assert game_id not in remaining and imported_id not in remaining, r.text
    finally:
        _admin_delete_games(base_url, admin_token, created_game_ids)


# ---------------------------------------------------------------------------
# Test 4 — updates to T7 types are structurally validated
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "question,broken_answer_data",
    [
        (
            _NUM_Q,
            {
                "correctValue": "not-a-number",
                "fullCreditTolerance": 0,
                "partialCreditTolerance": 3,
                "partialCreditRatio": 0.5,
            },
        ),
        (
            _CLICK_Q,
            {
                "target": {"x": 1.5, "y": 0.3},
                "fullCreditRadius": 0.03,
                "partialCreditRadius": 0.08,
                "partialCreditRatio": 0.5,
            },
        ),
    ],
    ids=["numeric_estimate", "click_region"],
)
def test_new_type_update_is_validated(
    base_url, admin_token, make_host, question, broken_answer_data
):
    course_id = create_course(base_url, admin_token, "T5 Update")
    host = make_host(course_id)
    game_id = _create_game(base_url, host, course_id, "T5 Update")

    try:
        qid = _add_question(base_url, host, game_id, question)

        r = httpx.put(
            f"{base_url}/api/game/games/{game_id}/questions/{qid}",
            json={"answer_data": broken_answer_data},
            headers=_admin_headers(host),
            timeout=10.0,
        )
        assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"

        stored = next(q for q in _questions(base_url, host, game_id) if q["id"] == qid)
        assert stored["answer_data"] == question["answer_data"], (
            f"Rejected update persisted: {stored['answer_data']!r}"
        )
    finally:
        _admin_delete_games(base_url, admin_token, [game_id])


# ---------------------------------------------------------------------------
# Test 5 — host manages a course roster
# ---------------------------------------------------------------------------


def test_host_manages_roster(base_url, admin_token, make_host):
    course_id = create_course(base_url, admin_token, "T5 Roster")
    host = make_host(course_id)
    host_h = _admin_headers(host)
    tag = _tag()
    a = _roster_row(f"t5a{tag}", f"T5 Student A {tag}")
    b = _roster_row(f"t5b{tag}", f"T5 Student B {tag}")
    import_url = f"{base_url}/api/game/courses/{course_id}/roster/import"

    # 1. Import two rows
    r = httpx.post(import_url, json={"rows": [a, b]}, headers=host_h, timeout=10.0)
    assert r.status_code == 200, f"Import failed ({r.status_code}): {r.text}"
    result = r.json()
    assert result["imported"] == 2, r.text
    assert result["deactivated"] == 0, r.text
    assert result["errors"] == [], r.text

    # 2. Both active
    entries = {e["netid"]: e for e in _roster(base_url, host, course_id)}
    assert entries[a["netid"]]["is_active"] is True
    assert entries[b["netid"]]["is_active"] is True

    # 3. Re-import without b -> b deactivated
    r = httpx.post(import_url, json={"rows": [a]}, headers=host_h, timeout=10.0)
    assert r.status_code == 200, f"Re-import failed ({r.status_code}): {r.text}"
    assert r.json()["deactivated"] == 1, r.text

    # 4. b deactivated, not deleted
    entries = {e["netid"]: e for e in _roster(base_url, host, course_id)}
    assert entries[a["netid"]]["is_active"] is True
    assert b["netid"] in entries, "Deactivated entry was deleted"
    assert entries[b["netid"]]["is_active"] is False

    # 5. Rename a
    a_id = entries[a["netid"]]["id"]
    r = httpx.patch(
        f"{base_url}/api/game/courses/{course_id}/roster/{a_id}",
        json={"full_name": "T5 Renamed"},
        headers=host_h,
        timeout=10.0,
    )
    assert r.status_code == 200, f"Patch failed ({r.status_code}): {r.text}"
    assert r.json()["full_name"] == "T5 Renamed", r.text
    entries = {e["netid"]: e for e in _roster(base_url, host, course_id)}
    assert entries[a["netid"]]["full_name"] == "T5 Renamed"


# ---------------------------------------------------------------------------
# Test 6 — a host of another course is denied course-scoped management
# ---------------------------------------------------------------------------

_OUTSIDER_ACTIONS = [
    "list-roster",
    "import-roster",
    "patch-roster",
    "create-game",
    "get-game",
    "create-room",
]


def _course_snapshot(base_url: str, admin_token: str, course_id: int):
    roster = sorted(
        (e["id"], e["netid"], e["full_name"], e["is_active"])
        for e in _roster(base_url, admin_token, course_id)
    )
    r = httpx.get(
        f"{base_url}/api/admin/games", headers=_admin_headers(admin_token), timeout=10.0
    )
    assert r.status_code == 200, f"Admin list games failed ({r.status_code}): {r.text}"
    games = {g["id"] for g in r.json() if g["course_id"] == course_id}
    return roster, games


@pytest.mark.parametrize("action", _OUTSIDER_ACTIONS, ids=_OUTSIDER_ACTIONS)
def test_outsider_denied_course_management(base_url, admin_token, make_host, action):
    course_id = create_course(base_url, admin_token, "T5 Target")
    other_course = create_course(base_url, admin_token, "T5 Other")
    game_id = _admin_create_game(base_url, admin_token, course_id, "T5 Target")
    cleanup_game_ids = [game_id]
    cleanup_session_ids: list[str] = []

    try:
        tag = _tag()
        r = httpx.post(
            f"{base_url}/api/game/courses/{course_id}/roster/import",
            json={"rows": [_roster_row(f"t5t{tag}", f"T5 Target {tag}")]},
            headers=_admin_headers(admin_token),
            timeout=10.0,
        )
        assert r.status_code == 200, (
            f"Admin roster import failed ({r.status_code}): {r.text}"
        )
        entry_id = _roster(base_url, admin_token, course_id)[0]["id"]

        outsider = make_host(other_course)
        out_h = _admin_headers(outsider)

        before = _course_snapshot(base_url, admin_token, course_id)

        if action == "list-roster":
            r = httpx.get(
                f"{base_url}/api/game/courses/{course_id}/roster",
                headers=out_h,
                timeout=10.0,
            )
        elif action == "import-roster":
            r = httpx.post(
                f"{base_url}/api/game/courses/{course_id}/roster/import",
                json={"rows": [_roster_row(f"t5x{tag}", f"T5 Intruder {tag}")]},
                headers=out_h,
                timeout=10.0,
            )
        elif action == "patch-roster":
            r = httpx.patch(
                f"{base_url}/api/game/courses/{course_id}/roster/{entry_id}",
                json={"full_name": "Hacked"},
                headers=out_h,
                timeout=10.0,
            )
        elif action == "create-game":
            r = httpx.post(
                f"{base_url}/api/game/games",
                json={
                    "title": f"T5 Intruder {tag}",
                    "description": "",
                    "course_id": course_id,
                },
                headers=out_h,
                timeout=10.0,
            )
            if r.status_code == 201:
                cleanup_game_ids.append(r.json()["id"])
        elif action == "get-game":
            r = httpx.get(
                f"{base_url}/api/game/games/{game_id}", headers=out_h, timeout=10.0
            )
        else:  # create-room
            r = httpx.post(
                f"{base_url}/api/game/rooms",
                json={"course_id": course_id, "game_id": game_id},
                headers=out_h,
                timeout=10.0,
            )
            if r.status_code == 201:
                cleanup_session_ids.append(r.json()["session_id"])

        assert r.status_code == 403, (
            f"{action}: expected 403, got {r.status_code}: {r.text}"
        )

        if action == "create-room":
            r = httpx.get(
                f"{base_url}/api/game/my-sessions", headers=out_h, timeout=10.0
            )
            assert r.status_code == 200, (
                f"my-sessions failed ({r.status_code}): {r.text}"
            )
            assert r.json() == [], f"Outsider has sessions: {r.text}"

        if action == "get-game":
            r = httpx.get(f"{base_url}/api/game/games", headers=out_h, timeout=10.0)
            assert r.status_code == 200, (
                f"List games failed ({r.status_code}): {r.text}"
            )
            assert game_id not in [g["id"] for g in r.json()], r.text

        after = _course_snapshot(base_url, admin_token, course_id)
        assert after == before, f"{action} changed course state: {before} -> {after}"
    finally:
        for sid in cleanup_session_ids:
            try:
                httpx.delete(
                    f"{base_url}/api/game/sessions/{sid}",
                    headers=_admin_headers(admin_token),
                    timeout=10.0,
                )
            except Exception as exc:  # noqa: BLE001 — cleanup must never raise
                logger.warning("Cleanup: deleting session %s failed: %s", sid, exc)
        _admin_delete_games(base_url, admin_token, cleanup_game_ids)


# ---------------------------------------------------------------------------
# Test 7 — a multi-course host cannot cross courses (mismatch regression)
# ---------------------------------------------------------------------------


def _active_rooms(base_url: str) -> int:
    r = httpx.get(f"{base_url}/api/health", timeout=10.0)
    assert r.status_code == 200, f"Health failed ({r.status_code}): {r.text}"
    return r.json()["activeRooms"]


def _my_sessions(base_url: str, token: str) -> list[dict]:
    r = httpx.get(
        f"{base_url}/api/game/my-sessions", headers=_admin_headers(token), timeout=10.0
    )
    assert r.status_code == 200, f"my-sessions failed ({r.status_code}): {r.text}"
    return r.json()


def test_multi_course_host_cannot_cross_courses(base_url, admin_token, make_host):
    course_a = create_course(base_url, admin_token, "T5 Cross A")
    course_b = create_course(base_url, admin_token, "T5 Cross B")
    created_session_ids: list[str] = []
    created_game_ids: list[int] = []

    def create_room_as(token: str, course_id: int, game_id: int) -> httpx.Response:
        """POST /rooms, recording any created session before the caller asserts."""
        r = httpx.post(
            f"{base_url}/api/game/rooms",
            json={"course_id": course_id, "game_id": game_id},
            headers=_admin_headers(token),
            timeout=10.0,
        )
        if r.status_code == 201:
            created_session_ids.append(r.json()["session_id"])
        return r

    try:
        game_a = _admin_create_game(base_url, admin_token, course_a, "T5 Cross A")
        created_game_ids.append(game_a)
        game_b = _admin_create_game(base_url, admin_token, course_b, "T5 Cross B")
        created_game_ids.append(game_b)

        # HOST of both courses: both access checks pass, only the course binding
        # stands between this host and a cross-course room.
        host_multi = make_host(course_a, course_b)
        # HOST of course A only: pins the guard after assert_host_can_use_game.
        host_a_only = make_host(course_a)

        # --- Part 1: rejected cross-course rooms, with no side effects ---
        # 1. Baseline
        assert _my_sessions(base_url, host_multi) == []
        assert _my_sessions(base_url, host_a_only) == []
        rooms_before = _active_rooms(base_url)

        # 2. Ordering check: authorized for course A, not for game_b's course.
        #    Must be 403 from assert_host_can_use_game, never the mismatch 409.
        r = create_room_as(host_a_only, course_a, game_b)
        assert r.status_code == 403, (
            f"host_a_only (course_a, game_b): expected 403, got {r.status_code}: {r.text}"
        )
        assert r.json()["error"] == "FORBIDDEN", r.text

        # 3. The mismatch regression
        r = create_room_as(host_multi, course_a, game_b)
        assert r.status_code == 409, (
            f"host_multi (course_a, game_b): expected 409, got {r.status_code}: {r.text}"
        )
        body = r.json()
        assert body["error"] == "CONFLICT", r.text
        assert "does not belong to course" in body["message"], r.text

        # 4. MySQL: no game_sessions row leaked
        assert _my_sessions(base_url, host_multi) == []
        assert _my_sessions(base_url, host_a_only) == []

        # 5. Redis: no room:* key leaked
        assert _active_rooms(base_url) == rooms_before

        # --- Part 2: positive control (matching pair) ---
        # 6.
        r = create_room_as(host_multi, course_a, game_a)
        assert r.status_code == 201, (
            f"host_multi (course_a, game_a): expected 201, got {r.status_code}: {r.text}"
        )
        session_id = r.json()["session_id"]
        room_code = r.json()["room_code"]

        # 7. Both probes detect the room
        sessions = _my_sessions(base_url, host_multi)
        assert len(sessions) == 1, sessions
        assert sessions[0]["session_id"] == session_id, sessions
        assert sessions[0]["status"] == "LOBBY", sessions
        assert _active_rooms(base_url) == rooms_before + 1

        # 8.
        r = httpx.get(
            f"{base_url}/api/game/rooms/{room_code}",
            headers=_admin_headers(host_multi),
            timeout=10.0,
        )
        assert r.status_code == 200, f"Room info failed ({r.status_code}): {r.text}"
        assert r.json()["course_id"] == course_a, r.text

        # 9. Explicit delete on the success path proves cleanup clears Redis
        #    (the finally retries it and ignores the 404).
        r = httpx.delete(
            f"{base_url}/api/game/sessions/{session_id}",
            headers=_admin_headers(host_multi),
            timeout=10.0,
        )
        assert r.status_code == 204, (
            f"Delete session failed ({r.status_code}): {r.text}"
        )
        assert _active_rooms(base_url) == rooms_before

        # --- Part 3: roster entry isolation, same two-course host ---
        # 10.
        tag = _tag()
        netid = f"t5c{tag}"
        original_name = f"T5 Cross Student {tag}"
        r = httpx.post(
            f"{base_url}/api/game/courses/{course_a}/roster/import",
            json={"rows": [_roster_row(netid, original_name)]},
            headers=_admin_headers(admin_token),
            timeout=10.0,
        )
        assert r.status_code == 200, (
            f"Admin roster import failed ({r.status_code}): {r.text}"
        )
        entry = next(
            e for e in _roster(base_url, admin_token, course_a) if e["netid"] == netid
        )
        a_entry_id = entry["id"]
        assert entry["full_name"] == original_name

        # 11. A's entry under B's URL -> 404 (looked up by (roster_id, course_id))
        r = httpx.patch(
            f"{base_url}/api/game/courses/{course_b}/roster/{a_entry_id}",
            json={"full_name": "Wrong Course"},
            headers=_admin_headers(host_multi),
            timeout=10.0,
        )
        assert r.status_code == 404, f"Expected 404, got {r.status_code}: {r.text}"

        # 12. Unchanged
        entry = next(
            e for e in _roster(base_url, admin_token, course_a) if e["netid"] == netid
        )
        assert entry["full_name"] == original_name, entry
    finally:
        # Cleanup only — no assertions, nothing that can raise.
        for sid in created_session_ids:
            try:
                httpx.delete(
                    f"{base_url}/api/game/sessions/{sid}",
                    headers=_admin_headers(admin_token),
                    timeout=10.0,
                )
            except Exception as exc:  # noqa: BLE001 — cleanup must never raise
                logger.warning("Cleanup: deleting session %s failed: %s", sid, exc)
        _admin_delete_games(base_url, admin_token, created_game_ids)
