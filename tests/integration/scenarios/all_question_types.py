"""
Core coverage scenarios: every question type × grading combination, with
players that answer correctly, incorrectly, and not at all.

Adding a new question type:
  1. Add a QuestionSpec for it here.
  2. Add a corresponding case to engine/scoring.py:compute_question_score().
  3. The test_game_flow parametrize picks it up automatically.
"""

from __future__ import annotations

import base64

from ..engine.scoring import GameScenario, PlayerScript, QuestionSpec

# A tiny, valid image for click_region's config.image — real question creation (not import)
# requires the {data, contentType} shape; the legacy imageUrl string only survives import.
_TEST_IMAGE = {
    "data": base64.b64encode(b"fake-image-bytes").decode(),
    "contentType": "image/png",
}

# ---------------------------------------------------------------------------
# Reusable question specs — multiple_choice and true_false
# ---------------------------------------------------------------------------

# Multiple-choice ACCURACY — correct answer is index 1 (Mercury, 1000 pts)
MC_ACCURACY = QuestionSpec(
    type="multiple_choice",
    grading_type="ACCURACY",
    prompt="Which planet is closest to the Sun?",
    config={
        "options": [
            {"type": "text", "value": "Venus"},
            {"type": "text", "value": "Mercury"},
            {"type": "text", "value": "Mars"},
            {"type": "text", "value": "Earth"},
        ]
    },
    answer_data={"answer_points": [0, 1000, 0, 0]},
    points_value=1000,
)

# Multiple-choice COMPLETENESS — any answer earns full points
MC_COMPLETENESS = QuestionSpec(
    type="multiple_choice",
    grading_type="COMPLETENESS",
    prompt="Which of these is your favourite colour?",
    config={
        "options": [
            {"type": "text", "value": "Red"},
            {"type": "text", "value": "Blue"},
            {"type": "text", "value": "Green"},
        ]
    },
    answer_data={"answer_points": [1000, 1000, 1000]},
    points_value=1000,
)

# True/False ACCURACY — correct answer is True (1000 pts)
TF_ACCURACY_TRUE = QuestionSpec(
    type="true_false",
    grading_type="ACCURACY",
    prompt="Water boils at 100 °C at sea level.",
    config={},
    answer_data={"answer_points": {"true": 1000, "false": 0}},
    points_value=1000,
)

# True/False ACCURACY — correct answer is False (1000 pts)
TF_ACCURACY_FALSE = QuestionSpec(
    type="true_false",
    grading_type="ACCURACY",
    prompt="The Great Wall of China is visible from space with the naked eye.",
    config={},
    answer_data={"answer_points": {"true": 0, "false": 1000}},
    points_value=1000,
)

# True/False COMPLETENESS — any answer earns full points
TF_COMPLETENESS = QuestionSpec(
    type="true_false",
    grading_type="COMPLETENESS",
    prompt="Would you visit Mars if given the chance?",
    config={},
    answer_data={"answer_points": {"true": 1000, "false": 1000}},
    points_value=1000,
)

# MC ACCURACY with many options — tests 10-option questions
MC_MANY_OPTIONS = QuestionSpec(
    type="multiple_choice",
    grading_type="ACCURACY",
    prompt="Which country has the largest land area?",
    config={
        "options": [
            {"type": "text", "value": v}
            for v in (
                "Canada",
                "Russia",
                "China",
                "USA",
                "Brazil",
                "Australia",
                "India",
                "Argentina",
                "Kazakhstan",
                "Algeria",
            )
        ]
    },
    # Russia (index 1) is correct
    answer_data={"answer_points": [0, 1000, 0, 0, 0, 0, 0, 0, 0, 0]},
    points_value=1000,
)

# ---------------------------------------------------------------------------
# Reusable question specs — fill_in_the_blank
# ---------------------------------------------------------------------------

# FITB ACCURACY, editDistance=0: only exact (case-insensitive, whitespace-normalised)
# matches are accepted.
FITB_ACCURACY_EXACT = QuestionSpec(
    type="fill_in_the_blank",
    grading_type="ACCURACY",
    prompt="What chess piece can only move diagonally?",
    config={"maxLength": 30},
    answer_data={
        "acceptedAnswers": ["bishop"],
        "answerPoints": [1000],
        "editDistance": 0,
    },
    points_value=1000,
)

# FITB ACCURACY, editDistance=1: one-character typos are forgiven.
# "Nill" (edit distance 1 from "nile") should earn full points.
FITB_ACCURACY_FUZZY = QuestionSpec(
    type="fill_in_the_blank",
    grading_type="ACCURACY",
    prompt="What is the name of the longest river in Africa?",
    config={"maxLength": 30},
    answer_data={
        "acceptedAnswers": ["Nile", "the Nile"],
        "answerPoints": [1000, 1000],
        "editDistance": 1,
    },
    points_value=1000,
)

# FITB COMPLETENESS: any non-empty answer earns full points; no correct answer.
FITB_COMPLETENESS = QuestionSpec(
    type="fill_in_the_blank",
    grading_type="COMPLETENESS",
    prompt="Name your favourite season.",
    config={"maxLength": 30},
    answer_data={},
    points_value=1000,
)

# ---------------------------------------------------------------------------
# Reusable question specs — numeric_estimate and click_region
# ---------------------------------------------------------------------------

# numeric_estimate ACCURACY: full credit at distance 0, partial within 3, miss beyond.
NUM_ACCURACY = QuestionSpec(
    type="numeric_estimate",
    grading_type="ACCURACY",
    prompt="In what year did the Apollo 11 moon landing happen?",
    config={"unit": ""},
    answer_data={
        "correctValue": 1969,
        "fullCreditTolerance": 0,
        "partialCreditTolerance": 3,
        "partialCreditRatio": 0.5,
    },
    points_value=1000,
)

# numeric_estimate COMPLETENESS: any answer earns full points; no correct value to check.
NUM_COMPLETENESS = QuestionSpec(
    type="numeric_estimate",
    grading_type="COMPLETENESS",
    prompt="How many hours of sleep did you get last night?",
    config={"unit": "hours"},
    answer_data={},
    points_value=1000,
)

# click_region ACCURACY: full credit within radius 0.03, partial within 0.08, miss beyond.
CLICK_ACCURACY = QuestionSpec(
    type="click_region",
    grading_type="ACCURACY",
    prompt="Click on Wisconsin.",
    config={"image": dict(_TEST_IMAGE)},
    answer_data={
        "target": {"x": 0.42, "y": 0.3},
        "fullCreditRadius": 0.03,
        "partialCreditRadius": 0.08,
        "partialCreditRatio": 0.5,
    },
    points_value=1000,
)

# click_region COMPLETENESS: any tap earns full points; no target to check.
CLICK_COMPLETENESS = QuestionSpec(
    type="click_region",
    grading_type="COMPLETENESS",
    prompt="Click anywhere on the map that looks interesting to you.",
    config={"image": dict(_TEST_IMAGE)},
    answer_data={},
    points_value=1000,
)

# multi_select ACCURACY — included here (not above, with the other pre-existing types) because
# this scenario is where isCorrect gets exercised for every non-trivially-scored type; no
# existing scenario in this file used multi_select before, so isCorrect's pre-existing
# mislabeling bug for this type had no regression coverage until this fix.
MS_ACCURACY = QuestionSpec(
    type="multi_select",
    grading_type="ACCURACY",
    prompt="Which of these are prime numbers? Select all that apply.",
    config={
        "options": [
            {"type": "text", "value": "4"},
            {"type": "text", "value": "7"},
            {"type": "text", "value": "9"},
            {"type": "text", "value": "11"},
        ]
    },
    answer_data={"answer_points": [-1000, 1000, -1000, 1000]},
    points_value=2000,
)

# ---------------------------------------------------------------------------
# Player answer helpers
# ---------------------------------------------------------------------------


def _correct(q: QuestionSpec) -> dict:
    """Return the first correct answer for a question."""
    if q.type == "multiple_choice":
        pts = q.answer_data["answer_points"]
        idx = next(i for i, p in enumerate(pts) if p == q.points_value)
        return {"selectedIndex": idx}
    if q.type == "true_false":
        pts = q.answer_data["answer_points"]
        correct_val = pts.get("true", 0) >= q.points_value
        return {"selectedValue": correct_val}
    if q.type == "fill_in_the_blank":
        return {"text": q.answer_data["acceptedAnswers"][0]}
    if q.type == "numeric_estimate":
        return {"value": q.answer_data["correctValue"]}
    if q.type == "click_region":
        target = q.answer_data["target"]
        return {"x": target["x"], "y": target["y"]}
    if q.type == "multi_select":
        pts = q.answer_data["answer_points"]
        return {"selectedIndices": [i for i, p in enumerate(pts) if p > 0]}
    raise NotImplementedError(f"No _correct helper for type {q.type!r}")


def _wrong(q: QuestionSpec) -> dict:
    """Return a wrong answer for a question."""
    if q.type == "multiple_choice":
        pts = q.answer_data["answer_points"]
        idx = next(i for i, p in enumerate(pts) if p < q.points_value)
        return {"selectedIndex": idx}
    if q.type == "true_false":
        pts = q.answer_data["answer_points"]
        correct_val = pts.get("true", 0) >= q.points_value
        return {"selectedValue": not correct_val}
    if q.type == "fill_in_the_blank":
        # "xxxxxxxx" has high edit distance from any realistic answer
        return {"text": "xxxxxxxx"}
    if q.type == "numeric_estimate":
        # Comfortably beyond partialCreditTolerance → 0 points
        tol = q.answer_data.get("partialCreditTolerance", 0)
        return {"value": q.answer_data["correctValue"] + tol + 10}
    if q.type == "click_region":
        # Comfortably beyond partialCreditRadius → 0 points
        target = q.answer_data["target"]
        radius = q.answer_data.get("partialCreditRadius", 0)
        return {"x": min(1.0, target["x"] + radius + 0.2), "y": target["y"]}
    if q.type == "multi_select":
        # Only negative-point options selected → score capped at 0, never correct
        pts = q.answer_data["answer_points"]
        wrong = [i for i, p in enumerate(pts) if p < 0]
        return {"selectedIndices": wrong[:1]}
    raise NotImplementedError(f"No _wrong helper for type {q.type!r}")


def _partial(q: QuestionSpec) -> dict:
    """
    Return a response landing strictly inside the partial-credit band — only meaningful for
    click_region / numeric_estimate's tiered-distance scoring, which the other types don't have.
    """
    if q.type == "numeric_estimate":
        full = q.answer_data.get("fullCreditTolerance", 0)
        partial = q.answer_data.get("partialCreditTolerance", 0)
        return {"value": q.answer_data["correctValue"] + (full + partial) / 2}
    if q.type == "click_region":
        target = q.answer_data["target"]
        full = q.answer_data.get("fullCreditRadius", 0)
        partial = q.answer_data.get("partialCreditRadius", 0)
        return {"x": min(1.0, target["x"] + (full + partial) / 2), "y": target["y"]}
    raise NotImplementedError(f"No _partial helper for type {q.type!r}")


def _any(q: QuestionSpec) -> dict:
    """Return any valid answer (used for COMPLETENESS questions)."""
    if q.type == "multiple_choice":
        return {"selectedIndex": 0}
    if q.type == "true_false":
        return {"selectedValue": True}
    if q.type == "fill_in_the_blank":
        return {"text": "anything"}
    if q.type == "numeric_estimate":
        return {"value": 0}
    if q.type == "click_region":
        return {"x": 0.5, "y": 0.5}
    raise NotImplementedError(f"No _any helper for type {q.type!r}")


# ---------------------------------------------------------------------------
# Scenarios — multiple_choice / true_false (existing)
# ---------------------------------------------------------------------------

ALL_TYPES = GameScenario(
    name="all_types_and_grading",
    description=(
        "One question of every type×grading combination. "
        "Four players: all-correct, all-wrong, all-skip, mixed."
    ),
    questions=[
        MC_ACCURACY,
        MC_COMPLETENESS,
        TF_ACCURACY_TRUE,
        TF_ACCURACY_FALSE,
        TF_COMPLETENESS,
        MC_MANY_OPTIONS,
    ],
    player_scripts=[
        # Player 0 — answers every question correctly / with any valid answer
        PlayerScript(
            responses=[
                _correct(MC_ACCURACY),
                _any(MC_COMPLETENESS),
                _correct(TF_ACCURACY_TRUE),
                _correct(TF_ACCURACY_FALSE),
                _any(TF_COMPLETENESS),
                _correct(MC_MANY_OPTIONS),
            ]
        ),
        # Player 1 — answers every question wrong (COMPLETENESS still earns pts)
        PlayerScript(
            responses=[
                _wrong(MC_ACCURACY),
                _any(MC_COMPLETENESS),  # wrong answer still earns on COMPLETENESS
                _wrong(TF_ACCURACY_TRUE),
                _wrong(TF_ACCURACY_FALSE),
                _any(TF_COMPLETENESS),
                _wrong(MC_MANY_OPTIONS),
            ]
        ),
        # Player 2 — skips every question
        PlayerScript(responses=[None, None, None, None, None, None]),
        # Player 3 — mixed: some correct, some wrong, some skipped
        PlayerScript(
            responses=[
                _correct(MC_ACCURACY),  # correct
                None,  # skip COMPLETENESS
                _wrong(TF_ACCURACY_TRUE),  # wrong
                None,  # skip ACCURACY
                _any(TF_COMPLETENESS),  # answered
                _correct(MC_MANY_OPTIONS),  # correct
            ]
        ),
    ],
)


SINGLE_PLAYER = GameScenario(
    name="single_player_all_correct",
    description="One player answers every question correctly. Simplest smoke test.",
    questions=[MC_ACCURACY, TF_ACCURACY_TRUE, TF_ACCURACY_FALSE, MC_COMPLETENESS],
    player_scripts=[
        PlayerScript(
            responses=[
                _correct(MC_ACCURACY),
                _correct(TF_ACCURACY_TRUE),
                _correct(TF_ACCURACY_FALSE),
                _any(MC_COMPLETENESS),
            ]
        ),
    ],
)


# ---------------------------------------------------------------------------
# Scenario — fill_in_the_blank (all variations)
# ---------------------------------------------------------------------------

FITB_TYPES = GameScenario(
    name="fill_in_the_blank_variations",
    description=(
        "Three FITB questions (exact-match ACCURACY, fuzzy ACCURACY, COMPLETENESS). "
        "Four players exercise: exact match, case-insensitive match, whitespace "
        "normalisation, within-edit-distance match, wrong answer, and skip."
    ),
    questions=[FITB_ACCURACY_EXACT, FITB_ACCURACY_FUZZY, FITB_COMPLETENESS],
    player_scripts=[
        # Player 0 — exact correct answers on every question
        #   Q1: "bishop"  → exact match → 1000 pts
        #   Q2: "Nile"    → exact match → 1000 pts
        #   Q3: "summer"  → COMPLETENESS → 1000 pts
        PlayerScript(
            responses=[
                {"text": "bishop"},
                {"text": "Nile"},
                {"text": "summer"},
            ]
        ),
        # Player 1 — case-insensitive and within-edit-distance variations
        #   Q1: "BISHOP"  → case-normalised to "bishop" → exact match → 1000 pts
        #   Q2: "Nill"    → normalised "nill"; levenshtein("nill","nile")=1 ≤ 1 → 1000 pts
        #   Q3: "WINTER"  → COMPLETENESS, any text → 1000 pts
        PlayerScript(
            responses=[
                {"text": "BISHOP"},
                {"text": "Nill"},
                {"text": "WINTER"},
            ]
        ),
        # Player 2 — whitespace-normalised correct, wrong on fuzzy, correct on completeness
        #   Q1: "  bishop  " → stripped to "bishop" → exact match → 1000 pts
        #   Q2: "Amazon"     → "amazon"; levenshtein("amazon","nile")=5 > 1 → 0 pts
        #   Q3: "pizza"      → COMPLETENESS → 1000 pts
        PlayerScript(
            responses=[
                {"text": "  bishop  "},
                {"text": "Amazon"},
                {"text": "pizza"},
            ]
        ),
        # Player 3 — wrong answer on exact, skip on fuzzy, skip on completeness
        #   Q1: "rook"  → "rook"; levenshtein("rook","bishop")=5 > 0 → 0 pts
        #   Q2: None    → skip → 0 pts
        #   Q3: None    → skip → 0 pts (even COMPLETENESS scores 0 for no answer)
        PlayerScript(
            responses=[
                {"text": "rook"},
                None,
                None,
            ]
        ),
    ],
)


# ---------------------------------------------------------------------------
# Scenario — numeric_estimate / click_region (tiered-distance scoring)
# ---------------------------------------------------------------------------

TIERED_TYPES = GameScenario(
    name="tiered_distance_types",
    description=(
        "numeric_estimate and click_region under both grading modes, plus multi_select "
        "(the only scenario in this file to exercise it, and the isCorrect regression case "
        "for its pre-existing mislabeling bug). Four players: full credit, partial credit, "
        "miss, and skip."
    ),
    questions=[
        NUM_ACCURACY,
        CLICK_ACCURACY,
        NUM_COMPLETENESS,
        CLICK_COMPLETENESS,
        MS_ACCURACY,
    ],
    player_scripts=[
        # Player 0 — full credit on every ACCURACY question
        PlayerScript(
            responses=[
                _correct(NUM_ACCURACY),
                _correct(CLICK_ACCURACY),
                _any(NUM_COMPLETENESS),
                _any(CLICK_COMPLETENESS),
                _correct(MS_ACCURACY),
            ]
        ),
        # Player 1 — partial credit on the two tiered-distance questions; multi_select has no
        # partial-credit concept, so this player just answers it correctly too.
        PlayerScript(
            responses=[
                _partial(NUM_ACCURACY),
                _partial(CLICK_ACCURACY),
                _any(NUM_COMPLETENESS),
                _any(CLICK_COMPLETENESS),
                _correct(MS_ACCURACY),
            ]
        ),
        # Player 2 — miss on every ACCURACY question (COMPLETENESS still earns full points)
        PlayerScript(
            responses=[
                _wrong(NUM_ACCURACY),
                _wrong(CLICK_ACCURACY),
                _any(NUM_COMPLETENESS),
                _any(CLICK_COMPLETENESS),
                _wrong(MS_ACCURACY),
            ]
        ),
        # Player 3 — skips everything
        PlayerScript(responses=[None, None, None, None, None]),
    ],
)


SCENARIOS: list[GameScenario] = [ALL_TYPES, SINGLE_PLAYER, FITB_TYPES, TIERED_TYPES]
