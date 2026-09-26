"""
Integration tests for T8 image support — admin CRUD, validation, and the
export/import round-trip — run against the live Docker stack (MySQL + Redis).

These are deliberately separate from test_game_flow.py: that file drives full
socket.io gameplay for scoring correctness; this file is about the admin-side
question API itself (create/update/export/import), which never needs a live
game session.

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
"""

from __future__ import annotations

import base64
import json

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
