"""
Unit tests for click_region / numeric_estimate structural validation, and for the
PUT/POST validation-symmetry fix on admin.update_question.

Runs against the FastAPI app directly via httpx.AsyncClient with mocked database
dependencies — no Docker stack required, mirroring test_auth.py's approach. The
Pydantic-level tests below need no app or DB at all.

Run with:
    cd tests/unit && pytest test_question_validation.py -v
"""

from __future__ import annotations

import base64
from unittest.mock import AsyncMock, MagicMock

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

# A tiny, valid base64 payload for the {data, contentType} embedded-image shape used by
# config.image (click_region), config.options[].image, and prompt_image.
_TEST_IMAGE = {
    "data": base64.b64encode(b"fake-image-bytes").decode(),
    "contentType": "image/png",
}


# ---------------------------------------------------------------------------
# QuestionCreate.validate_structure — click_region / numeric_estimate (Pydantic only)
# ---------------------------------------------------------------------------


class TestClickRegionValidation:
    def _valid_kwargs(self, **overrides):
        base = dict(
            type="click_region",
            grading_type="ACCURACY",
            prompt="Click on the target.",
            config={"image": dict(_TEST_IMAGE)},
            answer_data={
                "target": {"x": 0.5, "y": 0.5},
                "fullCreditRadius": 0.03,
                "partialCreditRadius": 0.08,
                "partialCreditRatio": 0.5,
            },
            points_value=1000,
        )
        base.update(overrides)
        return base

    def test_valid_question_passes(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(**self._valid_kwargs())  # must not raise

    def test_missing_image_rejected(self):
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(**self._valid_kwargs(config={}))

    def test_legacy_image_url_rejected_outside_import_context(self):
        """config.imageUrl (the pre-T8 shape) is only accepted under import context — the
        normal create/update path must stay strict, or the "replace, don't keep" decision
        would be silently undermined."""
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._valid_kwargs(config={"imageUrl": "https://example.com/map.png"})
            )

    def test_legacy_image_url_accepted_under_import_context(self):
        """v1 sample_games.json (T6) questions have imageUrl, never image — import must keep
        accepting them, with no image, rather than 422ing on a file that used to import fine."""
        from app.schemas.admin import QuestionCreate

        kwargs = self._valid_kwargs(config={"imageUrl": "https://example.com/map.png"})
        q = QuestionCreate.model_validate(kwargs, context={"import": True})
        assert q.config == {"imageUrl": "https://example.com/map.png"}

    def test_target_out_of_range_rejected(self):
        from app.schemas.admin import QuestionCreate

        bad = self._valid_kwargs()
        bad["answer_data"] = {**bad["answer_data"], "target": {"x": 1.5, "y": 0.5}}
        with pytest.raises(ValidationError):
            QuestionCreate(**bad)

    def test_partial_radius_smaller_than_full_rejected(self):
        from app.schemas.admin import QuestionCreate

        bad = self._valid_kwargs()
        bad["answer_data"] = {
            **bad["answer_data"],
            "fullCreditRadius": 0.1,
            "partialCreditRadius": 0.05,
        }
        with pytest.raises(ValidationError):
            QuestionCreate(**bad)

    def test_completeness_skips_answer_data_checks(self):
        from app.schemas.admin import QuestionCreate

        # ACCURACY-only fields absent entirely — must still pass under COMPLETENESS.
        QuestionCreate(
            **self._valid_kwargs(grading_type="COMPLETENESS", answer_data={})
        )


class TestNumericEstimateValidation:
    def _valid_kwargs(self, **overrides):
        base = dict(
            type="numeric_estimate",
            grading_type="ACCURACY",
            prompt="Guess the number.",
            config={"unit": "years"},
            answer_data={
                "correctValue": 1969,
                "fullCreditTolerance": 0,
                "partialCreditTolerance": 3,
                "partialCreditRatio": 0.5,
            },
            points_value=1000,
        )
        base.update(overrides)
        return base

    def test_valid_question_passes(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(**self._valid_kwargs())  # must not raise

    def test_missing_correct_value_rejected(self):
        from app.schemas.admin import QuestionCreate

        bad = self._valid_kwargs()
        del bad["answer_data"]["correctValue"]
        with pytest.raises(ValidationError):
            QuestionCreate(**bad)

    def test_full_tolerance_greater_than_partial_rejected(self):
        from app.schemas.admin import QuestionCreate

        bad = self._valid_kwargs()
        bad["answer_data"] = {
            **bad["answer_data"],
            "fullCreditTolerance": 5,
            "partialCreditTolerance": 3,
        }
        with pytest.raises(ValidationError):
            QuestionCreate(**bad)

    def test_ratio_out_of_range_rejected(self):
        from app.schemas.admin import QuestionCreate

        bad = self._valid_kwargs()
        bad["answer_data"] = {**bad["answer_data"], "partialCreditRatio": 1.5}
        with pytest.raises(ValidationError):
            QuestionCreate(**bad)

    def test_unit_is_optional(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(**self._valid_kwargs(config={}))  # must not raise


class TestImageOptionsAndPromptImage:
    """T8: multiple_choice/multi_select options are {type: text|image, ...}; prompt_image is a
    top-level optional {data, contentType} field, same embedded shape as config.image."""

    def _mc_kwargs(self, options, **overrides):
        base = dict(
            type="multiple_choice",
            grading_type="COMPLETENESS",
            prompt="Pick one.",
            config={"options": options},
            answer_data={},
        )
        base.update(overrides)
        return base

    def test_text_options_accepted(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(
            **self._mc_kwargs(
                [
                    {"type": "text", "value": "A"},
                    {"type": "text", "value": "B"},
                ]
            )
        )  # must not raise

    def test_image_options_accepted(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(
            **self._mc_kwargs(
                [
                    {"type": "image", **_TEST_IMAGE},
                    {"type": "text", "value": "B"},
                ]
            )
        )  # must not raise

    def test_plain_string_option_rejected(self):
        """The pre-T8 shape (plain strings) is rejected outside import — import_game
        normalizes these itself before validation; see _normalize_legacy_options."""
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(**self._mc_kwargs(["A", "B"]))

    def test_option_missing_type_rejected(self):
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._mc_kwargs([{"value": "A"}, {"type": "text", "value": "B"}])
            )

    def test_text_option_empty_value_rejected(self):
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._mc_kwargs(
                    [
                        {"type": "text", "value": ""},
                        {"type": "text", "value": "B"},
                    ]
                )
            )

    def test_image_option_malformed_base64_rejected(self):
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._mc_kwargs(
                    [
                        {
                            "type": "image",
                            "data": "!!!not-base64",
                            "contentType": "image/png",
                        },
                        {"type": "text", "value": "B"},
                    ]
                )
            )

    def test_image_option_disallowed_content_type_rejected(self):
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._mc_kwargs(
                    [
                        {
                            "type": "image",
                            "data": _TEST_IMAGE["data"],
                            "contentType": "image/svg+xml",
                        },
                        {"type": "text", "value": "B"},
                    ]
                )
            )

    def test_prompt_image_optional(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(
            **self._mc_kwargs(
                [{"type": "text", "value": "A"}, {"type": "text", "value": "B"}],
            )
        )  # prompt_image omitted entirely — must not raise

    def test_prompt_image_valid_accepted(self):
        from app.schemas.admin import QuestionCreate

        q = QuestionCreate(
            **self._mc_kwargs(
                [{"type": "text", "value": "A"}, {"type": "text", "value": "B"}],
                prompt_image=dict(_TEST_IMAGE),
            )
        )
        assert q.prompt_image == _TEST_IMAGE

    def test_prompt_image_oversized_rejected(self):
        from app.schemas.admin import QuestionCreate

        big = base64.b64encode(b"x" * (6 * 1024 * 1024)).decode()
        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._mc_kwargs(
                    [{"type": "text", "value": "A"}, {"type": "text", "value": "B"}],
                    prompt_image={"data": big, "contentType": "image/png"},
                )
            )

    def test_huge_prompt_image_rejected_without_full_decode(self):
        """Mean-review finding: _validate_image_dict used to base64-decode `data` in full before
        checking its length, so an arbitrarily large payload forced a large allocation before
        being rejected. A cheap length check on the raw base64 string now rejects it first —
        this asserts that rejection is fast, not just that it eventually happens."""
        import time

        from app.schemas.admin import QuestionCreate

        huge = "A" * (200 * 1024 * 1024)  # 200 MB of valid base64-alphabet characters
        start = time.monotonic()
        with pytest.raises(ValidationError):
            QuestionCreate(
                **self._mc_kwargs(
                    [{"type": "text", "value": "A"}, {"type": "text", "value": "B"}],
                    prompt_image={"data": huge, "contentType": "image/png"},
                )
            )
        elapsed = time.monotonic() - start
        assert elapsed < 0.5, (
            f"rejection took {elapsed:.2f}s — looks like the full payload got base64-decoded "
            "before the size check ran"
        )


class TestQuestionTypePatternAccepts:
    """The field-level `type` pattern must admit both new types, before validate_structure
    even runs — this is what the goldfish-tested spec flagged as the actual blocker."""

    def test_click_region_type_accepted(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(
            type="click_region",
            grading_type="COMPLETENESS",
            prompt="x",
            config={"image": dict(_TEST_IMAGE)},
            answer_data={},
        )

    def test_numeric_estimate_type_accepted(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(
            type="numeric_estimate",
            grading_type="COMPLETENESS",
            prompt="x",
            config={},
            answer_data={},
        )


# ---------------------------------------------------------------------------
# PUT /admin/games/{id}/questions/{id} — validation symmetry with POST
# ---------------------------------------------------------------------------


def _mock_question(**overrides) -> MagicMock:
    q = MagicMock()
    q.id = 1
    q.game_id = 1
    q.type = "click_region"
    q.grading_type = "COMPLETENESS"
    q.prompt = "Click somewhere"
    q.prompt_image = None
    q.config = {"image": dict(_TEST_IMAGE)}
    q.answer_data = {}
    q.time_limit_seconds = 30
    q.points_value = 1000.0
    q.order_index = 0
    for k, v in overrides.items():
        setattr(q, k, v)
    return q


@pytest_asyncio.fixture
async def admin_client():
    """AsyncClient backed by the FastAPI app, admin-authenticated, DB mocked."""
    from app.common.dependencies import require_admin
    from app.main import app

    mock_admin = MagicMock()
    mock_admin.id = "test-admin-id"
    mock_admin.role = "ADMIN"

    app.dependency_overrides[require_admin] = lambda: mock_admin

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        yield ac

    app.dependency_overrides.clear()


def _override_db(question: MagicMock):
    from app.database import get_db
    from app.main import app

    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = question
    mock_db = AsyncMock()
    mock_db.execute = AsyncMock(return_value=mock_result)

    async def override_get_db():
        yield mock_db

    app.dependency_overrides[get_db] = override_get_db


class TestUpdateQuestionValidationSymmetry:
    async def test_flipping_grading_type_alone_with_stale_answer_data_rejected(
        self, admin_client
    ):
        """
        The scenario the fix specifically targets: a COMPLETENESS click_region question (with
        empty answer_data — valid under COMPLETENESS) gets PUT to ACCURACY with no other field
        sent. The merged result needs target/fullCreditRadius/etc., which the stale empty
        answer_data doesn't have — this must now 422 instead of silently saving a malformed row.
        """
        _override_db(_mock_question())

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={"grading_type": "ACCURACY"},
        )
        assert r.status_code == 422

    async def test_valid_full_type_change_accepted(self, admin_client):
        _override_db(_mock_question())

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={
                "type": "numeric_estimate",
                "grading_type": "ACCURACY",
                "config": {},
                "answer_data": {
                    "correctValue": 5,
                    "fullCreditTolerance": 0,
                    "partialCreditTolerance": 1,
                    "partialCreditRatio": 0.5,
                },
            },
        )
        assert r.status_code == 200

    async def test_prompt_only_change_skips_revalidation(self, admin_client):
        """A PUT that touches none of type/grading_type/config/answer_data must not be blocked
        by this fix — it never triggers the merge-and-revalidate path."""
        _override_db(_mock_question())

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={"prompt": "A new prompt"},
        )
        assert r.status_code == 200

    async def test_multi_select_still_covered_by_symmetry_fix(self, admin_client):
        """The fix applies to all six types, not just the two new ones."""
        _override_db(
            _mock_question(
                type="multi_select",
                grading_type="COMPLETENESS",
                config={
                    "options": [
                        {"type": "text", "value": "A"},
                        {"type": "text", "value": "B"},
                    ]
                },
                answer_data={},
            )
        )

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={
                "grading_type": "ACCURACY"
            },  # answer_points now required, but missing
        )
        assert r.status_code == 422

    async def test_prompt_image_only_change_triggers_revalidation(self, admin_client):
        """T8 goldfish finding: a PUT that sets only prompt_image touches none of
        type/grading_type/config/answer_data, so the merge-and-revalidate guard must check
        prompt_image explicitly too, or bogus image data would sail through unvalidated."""
        _override_db(_mock_question())

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={
                "prompt_image": {
                    "data": "not-valid-base64!!!",
                    "contentType": "image/png",
                }
            },
        )
        assert r.status_code == 422

    async def test_prompt_image_only_change_with_valid_image_accepted(
        self, admin_client
    ):
        _override_db(_mock_question())

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={"prompt_image": dict(_TEST_IMAGE)},
        )
        assert r.status_code == 200

    async def test_prompt_image_explicit_null_clears_it(self, admin_client):
        """Mean-review finding: `body.prompt_image is not None` can't distinguish "omitted" from
        "explicitly set to null" — a PUT of {"prompt_image": null} from the Admin editor's Remove
        button must actually clear the column, not silently no-op and leave the old image in
        place (confirmed against a live stack before this test was written; this is the
        regression test for that fix)."""
        mock_q = _mock_question(prompt_image=dict(_TEST_IMAGE))
        _override_db(mock_q)

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={"prompt_image": None},
        )
        assert r.status_code == 200
        assert mock_q.prompt_image is None

    async def test_prompt_image_omitted_preserves_existing(self, admin_client):
        """The other half of the same fix: omitting prompt_image entirely on an unrelated-field
        PUT must still preserve the existing image, not clear it."""
        mock_q = _mock_question(prompt_image=dict(_TEST_IMAGE))
        _override_db(mock_q)

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={"time_limit_seconds": 45},
        )
        assert r.status_code == 200
        assert mock_q.prompt_image == _TEST_IMAGE
