"""
Integration tests for T8 image support — admin CRUD, validation, and the
export/import round-trip — run against the live Docker stack (MySQL + Redis).

These are deliberately separate from test_game_flow.py: that file drives full
socket.io gameplay for scoring correctness; this file is about the question
API itself (list/create/update/delete/export/import), which never needs to
play a game. (The one room it opens exists only to mint a GUEST token.)

Covers the T8 spec's Verification checklist items that unit tests can't reach
on their own — a real HTTP round-trip through a real server and a real MySQL
row, not just Pydantic validation in isolation:
  - images round-trip through create, unchanged, for all three fields
    (prompt, an option, click_region's canvas)
  - a click_region question with no image is rejected (422)
  - a malformed option item is rejected (422)
  - oversized / wrong-content-type images are rejected (422)
  - a PUT touching only prompt_image is validated, not silently accepted
  - export -> import reproduces working images, not dangling references
    (the property the rejected normalized-images-table design would have
    failed — see docs/plans/t8-image-support.md)
  - a v1 sample_games.json-style file (legacy imageUrl, no image) still
    imports successfully

Plus the access-control cases T5 asks for, on both the admin API and the
host-scoped mirror under /api/game (T8 requires images to be manageable from
the host interface too):
  - no token / a garbage token is rejected (401) before the image payload is
    even validated — with a control proving that payload really is a 422
    when the caller is authorized, so the 401 isn't vacuous
  - a GUEST, or a USER calling the admin API, is rejected (403)
  - a USER who HOSTs a *different* course is rejected (403) on this course's
    game — viewing images included — and nothing about the game changes
  - a USER who HOSTs *this* course can view, create, replace, delete, export
    and import image questions — the positive control that proves the 403s
    above are about course access, not "USERs can never do this"
"""

from __future__ import annotations

import base64
import json
import uuid

import httpx
import pytest

from .conftest import _admin_headers

# A tiny, deliberately-fake base64 payload. The backend only checks that it
# decodes as base64 and fits under the size cap — it doesn't sniff real image
# bytes (a documented, accepted gap — see "Known open risks" in the T8 spec).
_TEST_IMAGE = {
    "data": base64.b64encode(b"fake-png-bytes").decode(),
    "contentType": "image/png",
}


def _make_image(
    payload: bytes = b"fake-png-bytes", content_type: str = "image/png"
) -> dict:
    return {"data": base64.b64encode(payload).decode(), "contentType": content_type}


# ---------------------------------------------------------------------------
# Create — images round-trip unchanged
# ---------------------------------------------------------------------------


def test_prompt_image_round_trips(game_setup, base_url, admin_token):
    headers = _admin_headers(admin_token)
    body = {
        "type": "true_false",
        "grading_type": "COMPLETENESS",
        "prompt": "Does this image show up?",
        "prompt_image": _TEST_IMAGE,
        "config": {},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create failed: {r.text}"
    created = r.json()
    assert created["prompt_image"] == _TEST_IMAGE

    # Re-fetch through the list endpoint too — not just the create response.
    r = httpx.get(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 200
    fetched = next(q for q in r.json() if q["id"] == created["id"])
    assert fetched["prompt_image"] == _TEST_IMAGE


def test_multiple_choice_image_option_round_trips(game_setup, base_url, admin_token):
    headers = _admin_headers(admin_token)
    body = {
        "type": "multiple_choice",
        "grading_type": "ACCURACY",
        "prompt": "Which flag is this?",
        "config": {
            "options": [
                {"type": "image", **_TEST_IMAGE},
                {"type": "text", "value": "Not this one"},
            ]
        },
        "answer_data": {"answer_points": [1000, 0]},
        "points_value": 1000,
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create failed: {r.text}"
    options = r.json()["config"]["options"]
    assert options[0]["type"] == "image"
    assert options[0]["data"] == _TEST_IMAGE["data"]
    assert options[0]["contentType"] == _TEST_IMAGE["contentType"]
    assert options[1] == {"type": "text", "value": "Not this one"}


def test_click_region_image_round_trips(game_setup, base_url, admin_token):
    headers = _admin_headers(admin_token)
    body = {
        "type": "click_region",
        "grading_type": "COMPLETENESS",
        "prompt": "Tap anywhere.",
        "config": {"image": _TEST_IMAGE},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create failed: {r.text}"
    assert r.json()["config"]["image"] == _TEST_IMAGE


# ---------------------------------------------------------------------------
# Create — rejections
# ---------------------------------------------------------------------------


def test_click_region_without_image_rejected(game_setup, base_url, admin_token):
    headers = _admin_headers(admin_token)
    body = {
        "type": "click_region",
        "grading_type": "COMPLETENESS",
        "prompt": "Tap anywhere.",
        "config": {},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"


def test_click_region_legacy_image_url_rejected_outside_import(
    game_setup, base_url, admin_token
):
    """The legacy imageUrl shape is only accepted under import context — the normal create
    path (this test) must stay strict, or the "replace, don't keep" decision would be
    silently undermined."""
    headers = _admin_headers(admin_token)
    body = {
        "type": "click_region",
        "grading_type": "COMPLETENESS",
        "prompt": "Tap anywhere.",
        "config": {"imageUrl": "https://example.com/map.png"},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"


@pytest.mark.parametrize(
    "bad_option",
    [
        {"value": "missing type"},
        {"type": "image", "data": "not-valid-base64!!!", "contentType": "image/png"},
        {
            "type": "image",
            "data": base64.b64encode(b"x").decode(),
            "contentType": "image/svg+xml",
        },
    ],
)
def test_malformed_option_item_rejected(game_setup, base_url, admin_token, bad_option):
    headers = _admin_headers(admin_token)
    body = {
        "type": "multiple_choice",
        "grading_type": "COMPLETENESS",
        "prompt": "Pick one.",
        "config": {"options": [bad_option, {"type": "text", "value": "B"}]},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"


def test_oversized_prompt_image_rejected(game_setup, base_url, admin_token):
    headers = _admin_headers(admin_token)
    big_image = _make_image(payload=b"x" * (6 * 1024 * 1024))  # 6 MB > 5 MB cap
    body = {
        "type": "true_false",
        "grading_type": "COMPLETENESS",
        "prompt": "Too big.",
        "prompt_image": big_image,
        "config": {},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"


# ---------------------------------------------------------------------------
# Update — the PUT guard-condition fix (Goldfish finding)
# ---------------------------------------------------------------------------


def test_put_prompt_image_only_is_validated(game_setup, base_url, admin_token):
    """A PUT that sets only prompt_image touches none of type/grading_type/config/
    answer_data — the guard that decides whether to re-validate at all must check
    prompt_image explicitly, or this would 200 with bogus data instead of 422ing."""
    headers = _admin_headers(admin_token)
    create_body = {
        "type": "true_false",
        "grading_type": "COMPLETENESS",
        "prompt": "Original prompt.",
        "config": {},
        "answer_data": {},
    }
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=create_body,
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create failed: {r.text}"
    question_id = r.json()["id"]

    # Bogus data: rejected.
    r = httpx.put(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions/{question_id}",
        json={
            "prompt_image": {"data": "not-valid-base64!!!", "contentType": "image/png"}
        },
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"

    # Valid data: accepted and persisted.
    r = httpx.put(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions/{question_id}",
        json={"prompt_image": _TEST_IMAGE},
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
    assert r.json()["prompt_image"] == _TEST_IMAGE


def test_put_explicit_null_clears_prompt_image(game_setup, base_url, admin_token):
    """Mean-review finding: `body.prompt_image is not None` can't distinguish "omitted" from
    "explicitly set to null", so PUT {"prompt_image": null} — what the Admin editor's Remove
    button sends for an existing question — silently no-opped instead of clearing the column.
    Reproduced against this live stack before the fix; this is the permanent regression test."""
    headers = _admin_headers(admin_token)
    game_id = game_setup["game_id"]

    r = httpx.post(
        f"{base_url}/api/admin/games/{game_id}/questions",
        json={
            "type": "true_false",
            "grading_type": "COMPLETENESS",
            "prompt": "Has an image for now.",
            "prompt_image": _TEST_IMAGE,
            "config": {},
            "answer_data": {},
        },
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create failed: {r.text}"
    question_id = r.json()["id"]
    assert r.json()["prompt_image"] == _TEST_IMAGE

    r = httpx.put(
        f"{base_url}/api/admin/games/{game_id}/questions/{question_id}",
        json={"prompt_image": None},
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
    assert r.json()["prompt_image"] is None, (
        "prompt_image was not cleared by an explicit null — it silently kept the old image"
    )

    # Re-fetch through the list endpoint too, not just the PUT response.
    r = httpx.get(
        f"{base_url}/api/admin/games/{game_id}/questions",
        headers=headers,
        timeout=10.0,
    )
    fetched = next(q for q in r.json() if q["id"] == question_id)
    assert fetched["prompt_image"] is None

    # The other half: omitting prompt_image on an unrelated-field PUT must preserve an existing
    # image, not clear it as a side effect of this fix.
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_id}/questions",
        json={
            "type": "true_false",
            "grading_type": "COMPLETENESS",
            "prompt": "Has an image, stays.",
            "prompt_image": _TEST_IMAGE,
            "config": {},
            "answer_data": {},
        },
        headers=headers,
        timeout=10.0,
    )
    question_id_2 = r.json()["id"]
    r = httpx.put(
        f"{base_url}/api/admin/games/{game_id}/questions/{question_id_2}",
        json={"time_limit_seconds": 45},
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 200
    assert r.json()["prompt_image"] == _TEST_IMAGE, (
        "an unrelated-field PUT must not clear an existing prompt_image"
    )


# ---------------------------------------------------------------------------
# Export -> import round trip — the property the rejected table design failed
# ---------------------------------------------------------------------------


def test_export_import_round_trip_preserves_images(game_setup, base_url, admin_token):
    headers = _admin_headers(admin_token)
    game_id = game_setup["game_id"]

    questions = [
        {
            "type": "true_false",
            "grading_type": "COMPLETENESS",
            "prompt": "Prompt with an image.",
            "prompt_image": _TEST_IMAGE,
            "config": {},
            "answer_data": {},
        },
        {
            "type": "multiple_choice",
            "grading_type": "ACCURACY",
            "prompt": "Option image question.",
            "config": {
                "options": [
                    {"type": "image", **_TEST_IMAGE},
                    {"type": "text", "value": "Text option"},
                ]
            },
            "answer_data": {"answer_points": [1000, 0]},
            "points_value": 1000,
        },
        {
            "type": "click_region",
            "grading_type": "COMPLETENESS",
            "prompt": "Click region question.",
            "config": {"image": _TEST_IMAGE},
            "answer_data": {},
        },
    ]
    for q in questions:
        r = httpx.post(
            f"{base_url}/api/admin/games/{game_id}/questions",
            json=q,
            headers=headers,
            timeout=10.0,
        )
        assert r.status_code == 201, f"Create failed: {r.text}"

    # Export.
    r = httpx.get(
        f"{base_url}/api/admin/games/{game_id}/export", headers=headers, timeout=10.0
    )
    assert r.status_code == 200, f"Export failed: {r.status_code}: {r.text}"
    bundle = r.json()
    assert len(bundle["questions"]) == 3

    # Re-import into a brand new game.
    r = httpx.post(
        f"{base_url}/api/admin/games/import",
        files={"file": ("export.json", json.dumps(bundle), "application/json")},
        data={"course_id": game_setup["course_id"]},
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Import failed: {r.status_code}: {r.text}"
    imported_game_id = r.json()["game_id"]

    try:
        r = httpx.get(
            f"{base_url}/api/admin/games/{imported_game_id}/questions",
            headers=headers,
            timeout=10.0,
        )
        assert r.status_code == 200
        imported = sorted(r.json(), key=lambda q: q["order_index"])
        assert len(imported) == 3

        assert imported[0]["prompt_image"] == _TEST_IMAGE, (
            "Prompt image did not survive export/import — dangling reference"
        )
        opt0 = imported[1]["config"]["options"][0]
        assert opt0["type"] == "image" and opt0["data"] == _TEST_IMAGE["data"], (
            "Option image did not survive export/import — dangling reference"
        )
        assert imported[2]["config"]["image"] == _TEST_IMAGE, (
            "click_region image did not survive export/import — dangling reference"
        )
    finally:
        httpx.delete(
            f"{base_url}/api/admin/games/{imported_game_id}",
            headers=headers,
            timeout=10.0,
        )


def test_legacy_sample_game_import_still_works(base_url, admin_token):
    """A v1 sample_games.json-style bundle (T6): click_region has imageUrl, never image.
    Must still import successfully, with no image, not a 422 — the exact regression this
    feature could have introduced by replacing imageUrl outright."""
    headers = _admin_headers(admin_token)
    course_id = httpx.post(
        f"{base_url}/api/admin/courses",
        json={"name": "Legacy Import Test Course", "semester": "Test"},
        headers=headers,
        timeout=10.0,
    ).json()["id"]
    bundle = {
        "format": "buzzer/game",
        "version": 1,
        "game": {"title": "Legacy Import Test", "description": "", "max_players": 50},
        "questions": [
            {
                "type": "click_region",
                "grading_type": "COMPLETENESS",
                "prompt": "Legacy click_region question.",
                "config": {"imageUrl": "https://example.com/legacy-map.png"},
                "answer_data": {},
                "time_limit_seconds": 30,
                "points_value": 1000,
            },
            {
                "type": "multiple_choice",
                "grading_type": "ACCURACY",
                "prompt": "Legacy plain-string options question.",
                "config": {"options": ["Mars", "Jupiter", "Saturn"]},
                "answer_data": {"answer_points": [0, 0, 1000]},
                "time_limit_seconds": 30,
                "points_value": 1000,
            },
        ],
    }

    r = httpx.post(
        f"{base_url}/api/admin/games/import",
        files={"file": ("legacy.json", json.dumps(bundle), "application/json")},
        data={"course_id": course_id},
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, (
        f"Legacy import should succeed, got {r.status_code}: {r.text}"
    )
    game_id = r.json()["game_id"]

    try:
        r = httpx.get(
            f"{base_url}/api/admin/games/{game_id}/questions",
            headers=headers,
            timeout=10.0,
        )
        assert r.status_code == 200
        by_type = {q["type"]: q for q in r.json()}

        click_q = by_type["click_region"]
        assert click_q["config"].get("image") is None
        assert click_q["config"].get("imageUrl") == "https://example.com/legacy-map.png"

        mc_q = by_type["multiple_choice"]
        normalized = mc_q["config"]["options"]
        assert normalized == [
            {"type": "text", "value": "Mars"},
            {"type": "text", "value": "Jupiter"},
            {"type": "text", "value": "Saturn"},
        ], (
            f"Expected legacy string options normalized to {{type, value}}, got {normalized}"
        )
    finally:
        httpx.delete(
            f"{base_url}/api/admin/games/{game_id}", headers=headers, timeout=10.0
        )


# ---------------------------------------------------------------------------
# Access control (T5) — who may create, replace, export and import image
# questions, through both the admin API and the host-scoped /api/game mirror
# ---------------------------------------------------------------------------

_OTHER_IMAGE = _make_image(payload=b"a-different-image", content_type="image/jpeg")
_INVALID_IMAGE = {"data": "not-valid-base64!!!", "contentType": "image/png"}

# Every route that reads or writes question images: T8's "viewed, replaced, and
# deleted" plus create and the export/import bundle path.
_ACTIONS = ["list", "create", "update", "delete", "export", "import"]
# The subset whose payload carries an image, i.e. can be validated at all.
_PAYLOAD_ACTIONS = ["create", "update", "import"]


def _image_question_body(image: dict) -> dict:
    return {
        "type": "true_false",
        "grading_type": "COMPLETENESS",
        "prompt": "Access-control test question.",
        "prompt_image": image,
        "config": {},
        "answer_data": {},
    }


def _send(
    base_url: str,
    api: str,
    action: str,
    *,
    game_id: int,
    course_id: int,
    headers: dict,
    question_id: int | None = None,
    image: dict = _OTHER_IMAGE,
) -> httpx.Response:
    """One image-touching request. `api` is "admin" or "game" (the host mirror)."""
    root = f"{base_url}/api/{api}/games"
    if action == "list":
        return httpx.get(f"{root}/{game_id}/questions", headers=headers, timeout=10.0)
    if action == "delete":
        return httpx.delete(
            f"{root}/{game_id}/questions/{question_id}", headers=headers, timeout=10.0
        )
    if action == "create":
        return httpx.post(
            f"{root}/{game_id}/questions",
            json=_image_question_body(image),
            headers=headers,
            timeout=10.0,
        )
    if action == "update":
        return httpx.put(
            f"{root}/{game_id}/questions/{question_id}",
            json={"prompt_image": image},
            headers=headers,
            timeout=10.0,
        )
    if action == "export":
        return httpx.get(f"{root}/{game_id}/export", headers=headers, timeout=10.0)
    if action == "import":
        bundle = {
            "format": "buzzer/game",
            "version": 1,
            "game": {
                "title": "Access Control Import",
                "description": "",
                "max_players": 50,
            },
            "questions": [
                {
                    **_image_question_body(image),
                    "time_limit_seconds": 30,
                    "points_value": 1000,
                }
            ],
        }
        return httpx.post(
            f"{root}/import",
            files={"file": ("bundle.json", json.dumps(bundle), "application/json")},
            data={"course_id": course_id},
            headers=headers,
            timeout=10.0,
        )
    raise ValueError(f"unknown action {action!r}")


def _snapshot(base_url: str, admin_token: str, game_id: int, course_id: int) -> dict:
    """Everything a rejected request must leave untouched: this game's questions and
    their images, and the set of games in the course (a rejected import adds none)."""
    headers = _admin_headers(admin_token)
    r = httpx.get(
        f"{base_url}/api/admin/games/{game_id}/questions", headers=headers, timeout=10.0
    )
    assert r.status_code == 200
    questions = sorted((q["id"], q["prompt_image"]) for q in r.json())
    r = httpx.get(f"{base_url}/api/admin/games", headers=headers, timeout=10.0)
    assert r.status_code == 200
    games = sorted(g["id"] for g in r.json() if g["course_id"] == course_id)
    return {"questions": questions, "games_in_course": games}


def _create_course(base_url: str, admin_token: str, name: str) -> int:
    r = httpx.post(
        f"{base_url}/api/admin/courses",
        json={"name": f"{name} {uuid.uuid4().hex[:8]}", "semester": "Test"},
        headers=_admin_headers(admin_token),
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create course failed: {r.text}"
    return r.json()["id"]


@pytest.fixture()
def image_question(game_setup, base_url, admin_token) -> int:
    """An existing image question in game_setup's game, for the update cases."""
    r = httpx.post(
        f"{base_url}/api/admin/games/{game_setup['game_id']}/questions",
        json=_image_question_body(_TEST_IMAGE),
        headers=_admin_headers(admin_token),
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create failed: {r.text}"
    return r.json()["id"]


@pytest.fixture()
def make_host(docker_stack, base_url, admin_token):
    """Factory: make_host(course_id) creates a local USER with HOST access on that one
    course, logs them in, and returns their access token. Users are deleted on
    teardown (user_course_access rows go with them via ON DELETE CASCADE)."""
    headers = _admin_headers(admin_token)
    user_ids: list[str] = []

    def _make(course_id: int) -> str:
        username = f"t5host_{uuid.uuid4().hex[:8]}"
        password = "test-password-123"
        r = httpx.post(
            f"{base_url}/api/admin/users",
            json={"username": username, "display_name": username, "password": password},
            headers=headers,
            timeout=10.0,
        )
        assert r.status_code == 201, f"Create user failed: {r.text}"
        user_ids.append(r.json()["id"])
        r = httpx.post(
            f"{base_url}/api/admin/users/{user_ids[-1]}/course-access",
            json={"course_id": course_id, "role": "HOST"},
            headers=headers,
            timeout=10.0,
        )
        assert r.status_code == 204, f"Grant HOST failed: {r.text}"
        r = httpx.post(
            f"{base_url}/api/auth/login",
            json={"username": username, "password": password},
            timeout=10.0,
        )
        assert r.status_code == 200, f"Host login failed: {r.text}"
        return r.json()["access_token"]

    yield _make

    for user_id in user_ids:
        httpx.delete(
            f"{base_url}/api/admin/users/{user_id}", headers=headers, timeout=10.0
        )


@pytest.fixture(scope="module")
def guest_token(docker_stack, base_url, admin_token) -> str:
    """A GUEST access token. Guests only exist inside a room, so this sets up a
    throwaway course/game/room; teardown deletes the session (which clears the
    room's Redis state — deleting the game alone would not) and then the game."""
    headers = _admin_headers(admin_token)
    tag = uuid.uuid4().hex[:8]
    course_id = _create_course(base_url, admin_token, "Guest Fixture Course")
    r = httpx.post(
        f"{base_url}/api/admin/games",
        json={
            "title": f"Guest Fixture Game {tag}",
            "description": "",
            "course_id": course_id,
        },
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create game failed: {r.text}"
    game_id = r.json()["id"]
    r = httpx.post(
        f"{base_url}/api/game/rooms",
        json={"course_id": course_id, "game_id": game_id},
        headers=headers,
        timeout=10.0,
    )
    assert r.status_code == 201, f"Create room failed: {r.text}"
    room = r.json()
    r = httpx.post(
        f"{base_url}/api/auth/guest",
        json={
            "display_name": f"Guest_{tag}",
            "email": f"guest.{tag}@example.com",
            "room_code": room["room_code"],
        },
        timeout=10.0,
    )
    assert r.status_code == 200, f"Guest token failed: {r.text}"

    yield r.json()["access_token"]

    httpx.delete(
        f"{base_url}/api/game/sessions/{room['session_id']}",
        headers=headers,
        timeout=10.0,
    )
    httpx.delete(f"{base_url}/api/admin/games/{game_id}", headers=headers, timeout=10.0)


@pytest.mark.parametrize("action", _ACTIONS)
@pytest.mark.parametrize("api", ["admin", "game"])
@pytest.mark.parametrize(
    "auth_headers",
    [{}, {"Authorization": "Bearer not-a-real-token"}],
    ids=["no-token", "garbage-token"],
)
def test_unauthenticated_rejected_before_image_validation(
    game_setup, image_question, base_url, admin_token, api, action, auth_headers
):
    """Where there is a payload, it carries an invalid image on purpose: the answer
    must be 401, not 422 — otherwise an anonymous caller could probe the image
    validation rules. test_invalid_image_payload_is_422_when_authorized is the
    control proving that same payload really would 422."""
    before = _snapshot(
        base_url, admin_token, game_setup["game_id"], game_setup["course_id"]
    )
    r = _send(
        base_url,
        api,
        action,
        game_id=game_setup["game_id"],
        question_id=image_question,
        course_id=game_setup["course_id"],
        headers=auth_headers,
        image=_INVALID_IMAGE,
    )
    assert r.status_code == 401, f"Expected 401, got {r.status_code}: {r.text}"
    assert (
        _snapshot(base_url, admin_token, game_setup["game_id"], game_setup["course_id"])
        == before
    )


@pytest.mark.parametrize("action", _PAYLOAD_ACTIONS)
@pytest.mark.parametrize("api", ["admin", "game"])
def test_invalid_image_payload_is_422_when_authorized(
    game_setup, image_question, base_url, admin_token, api, action
):
    """Control for the 401 test above: without it, that test would still pass if
    _INVALID_IMAGE were somehow accepted, and "rejected before validation" would be
    an untested claim. ADMIN passes the host mirror's course check unconditionally."""
    before = _snapshot(
        base_url, admin_token, game_setup["game_id"], game_setup["course_id"]
    )
    r = _send(
        base_url,
        api,
        action,
        game_id=game_setup["game_id"],
        question_id=image_question,
        course_id=game_setup["course_id"],
        headers=_admin_headers(admin_token),
        image=_INVALID_IMAGE,
    )
    assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"
    assert (
        _snapshot(base_url, admin_token, game_setup["game_id"], game_setup["course_id"])
        == before
    )


@pytest.mark.parametrize("action", _ACTIONS)
@pytest.mark.parametrize("caller", ["guest", "host-of-this-course"])
def test_non_admin_rejected_from_admin_image_endpoints(
    game_setup,
    image_question,
    base_url,
    admin_token,
    guest_token,
    make_host,
    caller,
    action,
):
    """The admin API is ADMIN-only — even a USER who legitimately HOSTs this course
    must go through /api/game, not /api/admin."""
    token = guest_token if caller == "guest" else make_host(game_setup["course_id"])
    before = _snapshot(
        base_url, admin_token, game_setup["game_id"], game_setup["course_id"]
    )
    r = _send(
        base_url,
        "admin",
        action,
        game_id=game_setup["game_id"],
        question_id=image_question,
        course_id=game_setup["course_id"],
        headers=_admin_headers(token),
    )
    assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"
    assert (
        _snapshot(base_url, admin_token, game_setup["game_id"], game_setup["course_id"])
        == before
    )


@pytest.mark.parametrize("action", _ACTIONS)
@pytest.mark.parametrize("caller", ["guest", "host-of-other-course"])
def test_outsider_rejected_from_host_image_endpoints(
    game_setup,
    image_question,
    base_url,
    admin_token,
    guest_token,
    make_host,
    caller,
    action,
):
    """The host mirror is course-scoped: hosting *some* course is not enough to read or
    change another course's image questions, or to import a game into it."""
    if caller == "guest":
        token = guest_token
    else:
        token = make_host(_create_course(base_url, admin_token, "Other Course"))
    before = _snapshot(
        base_url, admin_token, game_setup["game_id"], game_setup["course_id"]
    )
    r = _send(
        base_url,
        "game",
        action,
        game_id=game_setup["game_id"],
        question_id=image_question,
        course_id=game_setup["course_id"],
        headers=_admin_headers(token),
    )
    assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"
    assert (
        _snapshot(base_url, admin_token, game_setup["game_id"], game_setup["course_id"])
        == before
    )


@pytest.mark.parametrize("action", _PAYLOAD_ACTIONS)
def test_outsider_rejected_before_image_validation(
    game_setup, image_question, base_url, admin_token, make_host, action
):
    """The signed-in counterpart of the 401 test: a HOST of another course sending an
    invalid image must get 403, not 422. Mean-review finding — the course check used to
    run inside the handler, after FastAPI had already validated the body, so any USER
    could probe the image rules on any game (or on a game id that doesn't exist)."""
    token = make_host(_create_course(base_url, admin_token, "Other Course"))
    r = _send(
        base_url,
        "game",
        action,
        game_id=game_setup["game_id"],
        question_id=image_question,
        course_id=game_setup["course_id"],
        headers=_admin_headers(token),
        image=_INVALID_IMAGE,
    )
    assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"


def test_course_host_can_manage_image_questions(
    game_setup, base_url, admin_token, make_host
):
    """Positive control for the 403s above: a HOST of this course can do everything
    an outsider was refused, with the images actually persisted."""
    game_id, course_id = game_setup["game_id"], game_setup["course_id"]
    headers = _admin_headers(make_host(course_id))
    send = dict(game_id=game_id, course_id=course_id, headers=headers)

    r = _send(base_url, "game", "create", image=_TEST_IMAGE, **send)
    assert r.status_code == 201, f"Host create failed: {r.status_code}: {r.text}"
    question_id = r.json()["id"]
    assert r.json()["prompt_image"] == _TEST_IMAGE

    r = _send(base_url, "game", "list", **send)
    assert r.status_code == 200, f"Host list failed: {r.status_code}: {r.text}"
    assert [(q["id"], q["prompt_image"]) for q in r.json()] == [
        (question_id, _TEST_IMAGE)
    ]

    r = _send(
        base_url, "game", "update", question_id=question_id, image=_OTHER_IMAGE, **send
    )
    assert r.status_code == 200, f"Host replace failed: {r.status_code}: {r.text}"
    # Confirm the replacement through the admin view, not just the host's own response.
    assert _snapshot(base_url, admin_token, game_id, course_id)["questions"] == [
        (question_id, _OTHER_IMAGE)
    ]

    r = _send(base_url, "game", "export", question_id=question_id, **send)
    assert r.status_code == 200, f"Host export failed: {r.status_code}: {r.text}"
    assert [q["prompt_image"] for q in r.json()["questions"]] == [_OTHER_IMAGE]

    r = _send(
        base_url, "game", "import", question_id=question_id, image=_TEST_IMAGE, **send
    )
    assert r.status_code == 201, f"Host import failed: {r.status_code}: {r.text}"
    imported_game_id = r.json()["game_id"]
    try:
        r = httpx.get(
            f"{base_url}/api/game/games/{imported_game_id}/questions",
            headers=headers,
            timeout=10.0,
        )
        assert r.status_code == 200
        assert [q["prompt_image"] for q in r.json()] == [_TEST_IMAGE]
    finally:
        httpx.delete(
            f"{base_url}/api/admin/games/{imported_game_id}",
            headers=_admin_headers(admin_token),
            timeout=10.0,
        )

    r = _send(base_url, "game", "delete", question_id=question_id, **send)
    assert r.status_code == 204, f"Host delete failed: {r.status_code}: {r.text}"
    assert _snapshot(base_url, admin_token, game_id, course_id)["questions"] == []
