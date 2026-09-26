"""
Scoring logic that mirrors backend calculate_score() exactly.

Kept intentionally independent of the backend source — if the two ever diverge,
the test will catch the discrepancy.  Update this file when a new question type
or grading method is added to the backend.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field


# ---------------------------------------------------------------------------
# Data model
# ---------------------------------------------------------------------------


@dataclass
class QuestionSpec:
    """Declarative description of one question — mirrors the DB Question model."""

    type: str  # 'multiple_choice' | 'true_false' | 'fill_in_the_blank' |
    # 'multi_select' | 'click_region' | 'numeric_estimate'
    grading_type: str  # 'ACCURACY' | 'COMPLETENESS'
    prompt: str
    config: dict  # e.g. {"options": [{"type": "text", "value": "A"}, ...]}
    answer_data: dict  # e.g. {"answer_points": [0, 1000, 0]}
    points_value: int = 1000
    time_limit_seconds: int = 30


@dataclass
class PlayerScript:
    """
    One player's responses for every question in a scenario.
    Each entry corresponds positionally to GameScenario.questions.
      None  →  player does not answer (late join, skip)
      dict  →  answer_data payload submitted via submit_answer
    """

    responses: list[dict | None]


@dataclass
class GameScenario:
    """Complete, self-describing game that can be executed and verified."""

    name: str
    questions: list[QuestionSpec]
    player_scripts: list[PlayerScript]
    # Optional human-readable description shown in pytest output
    description: str = ""

    # Derived fields (populated by __post_init__)
    _expected_scores: list[int] = field(default_factory=list, init=False, repr=False)

    def __post_init__(self):
        self._expected_scores = [
            compute_player_score(self, i) for i in range(len(self.player_scripts))
        ]

    @property
    def expected_scores(self) -> list[int]:
        return self._expected_scores

    def __str__(self):
        return self.name


# ---------------------------------------------------------------------------
# FITB helpers — mirror backend normalization and Levenshtein logic exactly
# ---------------------------------------------------------------------------


def _normalize_fitb(text: str) -> str:
    """Mirrors backend: lowercase + collapse all whitespace."""
    return " ".join(text.lower().split())


def _levenshtein(a: str, b: str) -> int:
    """Classic DP Levenshtein distance — mirrors rapidfuzz.distance.Levenshtein."""
    m, n = len(a), len(b)
    dp = list(range(n + 1))
    for i in range(1, m + 1):
        prev = dp[:]
        dp[0] = i
        for j in range(1, n + 1):
            if a[i - 1] == b[j - 1]:
                dp[j] = prev[j - 1]
            else:
                dp[j] = 1 + min(prev[j], dp[j - 1], prev[j - 1])
    return dp[n]


# ---------------------------------------------------------------------------
# Tiered-distance scoring — mirrors backend game_service.score_by_distance()
# ---------------------------------------------------------------------------


def _score_by_distance(
    distance: float,
    full_band: float,
    partial_band: float,
    ratio: float,
    max_points: float,
) -> float:
    if distance <= full_band:
        return max_points
    if distance <= partial_band:
        return max_points * ratio
    return 0


# ---------------------------------------------------------------------------
# Scoring functions — must stay in sync with backend calculate_score()
# ---------------------------------------------------------------------------


def compute_question_score(q: QuestionSpec, response: dict | None) -> int:
    """
    Return the points awarded for one player's response to one question.
    Mirrors backend game_service.calculate_score() logic exactly.
    """
    if response is None:
        return 0  # no answer → 0 points regardless of grading type

    if q.grading_type == "COMPLETENESS":
        return q.points_value  # any answer → full points

    # ACCURACY grading
    if q.type == "multiple_choice":
        selected = response.get("selectedIndex")
        if selected is None:
            return 0
        pts_list: list[int] = q.answer_data.get("answer_points", [])
        if not (0 <= selected < len(pts_list)):
            return 0
        return pts_list[selected]

    if q.type == "true_false":
        selected = response.get("selectedValue")
        if selected is None:
            return 0
        pts_map: dict = q.answer_data.get("answer_points", {})
        key = "true" if selected else "false"
        return pts_map.get(key, 0)

    if q.type == "fill_in_the_blank":
        text = _normalize_fitb(response.get("text") or "")
        if not text:
            return 0
        accepted = [
            _normalize_fitb(a) for a in q.answer_data.get("acceptedAnswers", [])
        ]
        max_dist = int(q.answer_data.get("editDistance", 0))
        if any(_levenshtein(text, a) <= max_dist for a in accepted):
            return q.points_value
        return 0

    if q.type == "multi_select":
        selected = response.get("selectedIndices")
        if not isinstance(selected, list):
            return 0
        pts_list: list[int] = q.answer_data.get("answer_points", [])
        raw = sum(
            pts_list[i]
            for i in selected
            if isinstance(i, int) and 0 <= i < len(pts_list)
        )
        return max(0.0, raw)

    if q.type == "numeric_estimate":
        value = response.get("value")
        if value is None:
            return 0
        distance = abs(value - q.answer_data.get("correctValue", 0))
        return _score_by_distance(
            distance,
            q.answer_data.get("fullCreditTolerance", 0),
            q.answer_data.get("partialCreditTolerance", 0),
            q.answer_data.get("partialCreditRatio", 0),
            q.points_value,
        )

    if q.type == "click_region":
        x, y = response.get("x"), response.get("y")
        if x is None or y is None:
            return 0
        target = q.answer_data.get("target", {})
        distance = math.dist((x, y), (target.get("x", 0), target.get("y", 0)))
        return _score_by_distance(
            distance,
            q.answer_data.get("fullCreditRadius", 0),
            q.answer_data.get("partialCreditRadius", 0),
            q.answer_data.get("partialCreditRatio", 0),
            q.points_value,
        )

    # Unknown question type — extend here when new types are added
    return 0


def compute_is_correct(q: QuestionSpec, response: dict | None) -> bool:
    """
    Mirrors backend game_service.calculate_score()'s is_correct logic exactly. Used to check
    the isCorrect field on the live RESULTS-phase payload (websocket/gateway.py's
    question_results event) — a separate payload/code path from compute_question_score's
    points, which feeds the game_over questionSummary instead.
    """
    if response is None:
        return False

    if q.grading_type == "COMPLETENESS":
        return True  # any answer is "correct" under COMPLETENESS

    if q.type == "multiple_choice":
        selected = response.get("selectedIndex")
        if selected is None:
            return False
        pts_list: list[int] = q.answer_data.get("answer_points", [])
        if not (0 <= selected < len(pts_list)):
            return False
        return pts_list[selected] == q.points_value

    if q.type == "true_false":
        selected = response.get("selectedValue")
        if selected is None:
            return False
        pts_map: dict = q.answer_data.get("answer_points", {})
        key = "true" if selected else "false"
        return pts_map.get(key, 0) == q.points_value

    if q.type == "fill_in_the_blank":
        text = _normalize_fitb(response.get("text") or "")
        if not text:
            return False
        accepted = [
            _normalize_fitb(a) for a in q.answer_data.get("acceptedAnswers", [])
        ]
        max_dist = int(q.answer_data.get("editDistance", 0))
        return any(_levenshtein(text, a) <= max_dist for a in accepted)

    if q.type == "multi_select":
        selected = response.get("selectedIndices")
        if not isinstance(selected, list):
            return False
        pts_list = q.answer_data.get("answer_points", [])
        raw = sum(
            pts_list[i]
            for i in selected
            if isinstance(i, int) and 0 <= i < len(pts_list)
        )
        score = max(0.0, raw)
        return score >= q.points_value and q.points_value > 0

    if q.type == "numeric_estimate":
        value = response.get("value")
        if value is None:
            return False
        distance = abs(value - q.answer_data.get("correctValue", 0))
        return distance <= q.answer_data.get("fullCreditTolerance", 0)

    if q.type == "click_region":
        x, y = response.get("x"), response.get("y")
        if x is None or y is None:
            return False
        target = q.answer_data.get("target", {})
        distance = math.dist((x, y), (target.get("x", 0), target.get("y", 0)))
        return distance <= q.answer_data.get("fullCreditRadius", 0)

    return False


def compute_player_score(scenario: GameScenario, player_idx: int) -> int:
    """Sum of compute_question_score across all questions for one player."""
    script = scenario.player_scripts[player_idx]
    return sum(
        compute_question_score(q, r)
        for q, r in zip(scenario.questions, script.responses)
    )


def compute_expected_summary(scenario: GameScenario, player_idx: int) -> list[dict]:
    """
    Build the per-question summary we expect to see in the game_over payload.
    Mirrors the structure returned by backend get_player_question_summary().
    """
    script = scenario.player_scripts[player_idx]
    summary = []
    for q, response in zip(scenario.questions, script.responses):
        points = compute_question_score(q, response)
        reveal = _build_reveal(q)
        summary.append(
            {
                "pointsAwarded": points,
                "playerAnswer": response,
                "answerReveal": reveal,
                "gradingType": q.grading_type,
                "type": q.type,
            }
        )
    return summary


def _build_reveal(q: QuestionSpec) -> dict:
    """Build the answerReveal dict the backend will produce for a question."""
    if q.grading_type == "COMPLETENESS":
        return {"type": "completeness"}
    if q.type == "multiple_choice":
        pts = q.answer_data.get("answer_points", [])
        correct = [i for i, p in enumerate(pts) if p >= q.points_value]
        return {"type": "multiple_choice", "correctIndices": correct}
    if q.type == "true_false":
        pts_map = q.answer_data.get("answer_points", {})
        correct_true = pts_map.get("true", 0) >= q.points_value
        return {"type": "true_false", "correctValue": correct_true}
    if q.type == "fill_in_the_blank":
        return {
            "type": "fill_in_the_blank",
            "acceptedAnswers": q.answer_data.get("acceptedAnswers", []),
            "editDistance": q.answer_data.get("editDistance", 0),
        }
    if q.type == "multi_select":
        return {
            "type": "multi_select",
            "answerPoints": q.answer_data.get("answer_points", []),
        }
    if q.type == "numeric_estimate":
        return {
            "type": "numeric_estimate",
            "correctValue": q.answer_data.get("correctValue"),
            "fullCreditTolerance": q.answer_data.get("fullCreditTolerance"),
            "partialCreditTolerance": q.answer_data.get("partialCreditTolerance"),
        }
    if q.type == "click_region":
        return {
            "type": "click_region",
            "target": q.answer_data.get("target"),
            "fullCreditRadius": q.answer_data.get("fullCreditRadius"),
            "partialCreditRadius": q.answer_data.get("partialCreditRadius"),
        }
    return {}
