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

from unittest.mock import AsyncMock, MagicMock

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError


# ---------------------------------------------------------------------------
# QuestionCreate.validate_structure — click_region / numeric_estimate (Pydantic only)
# ---------------------------------------------------------------------------

class TestClickRegionValidation:
    def _valid_kwargs(self, **overrides):
        base = dict(
            type="click_region",
            grading_type="ACCURACY",
            prompt="Click on the target.",
            config={"imageUrl": "https://example.com/map.png"},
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

    def test_missing_image_url_rejected(self):
        from app.schemas.admin import QuestionCreate

        with pytest.raises(ValidationError):
            QuestionCreate(**self._valid_kwargs(config={}))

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
        QuestionCreate(**self._valid_kwargs(grading_type="COMPLETENESS", answer_data={}))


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


class TestQuestionTypePatternAccepts:
    """The field-level `type` pattern must admit both new types, before validate_structure
    even runs — this is what the goldfish-tested spec flagged as the actual blocker."""

    def test_click_region_type_accepted(self):
        from app.schemas.admin import QuestionCreate

        QuestionCreate(
            type="click_region",
            grading_type="COMPLETENESS",
            prompt="x",
            config={"imageUrl": "https://example.com/a.png"},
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
    q.config = {"imageUrl": "https://example.com/map.png"}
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
    async def test_flipping_grading_type_alone_with_stale_answer_data_rejected(self, admin_client):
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
        _override_db(_mock_question(
            type="multi_select",
            grading_type="COMPLETENESS",
            config={"options": ["A", "B"]},
            answer_data={},
        ))

        r = await admin_client.put(
            "/api/admin/games/1/questions/1",
            json={"grading_type": "ACCURACY"},  # answer_points now required, but missing
        )
        assert r.status_code == 422
