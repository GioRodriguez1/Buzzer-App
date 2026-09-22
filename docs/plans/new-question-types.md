# New Question Types: `click_region` and `numeric_estimate` (T7)

## Problem

Buzzer ships four question types (`multiple_choice`, `true_false`, `fill_in_the_blank`,
`multi_select`). T7 requires two more, built as full vertical slices through the database, backend
validation and scoring, and all three frontends (host, player, admin): one must use HTML Canvas as
the player's interaction surface, one should suit a classroom and the other a party, and each needs
its own defined scoring approach.

## Technical Plan

Two new types:

- **`click_region`** (canvas-based, classroom fit) — a background image on the player's `<canvas>`;
  the player taps their best guess at a single target location; scored by distance from the true
  target, with two tiers of credit.
- **`numeric_estimate`** (party fit) — a single numeric guess; scored by distance from the correct
  value, the same two-tier credit model as `click_region`, just in one dimension instead of two.

Both share one scoring shape — a continuous-valued guess scored by distance from the truth, full
credit within a tight band, partial credit within a looser band, zero beyond it — implemented once
as a small shared backend helper both types call (see Detailed Implementation).

Two cross-cutting fixes ride along with this work, both applying more broadly than just the two new
types:

- **Partial-credit display.** The player-facing "Correct!"/"Incorrect" outcome today is derived
  from `yourPoints > 0`, with no real correctness signal in the payload driving it. This already
  mislabels `multi_select`'s existing partial-credit outcomes, not just the two new types' — the fix
  adds a real `isCorrect` field to that payload and a third "Close!" state, and is scoped to cover
  `multi_select` too, not just the two new types.
- **`QuestionUpdate` (PUT) validation symmetry.** Today only question *creation* validates that
  `config`/`answer_data` match the question's `type` and `grading_type`; an update can silently save
  a malformed question. The fix re-runs the same structural check on update when it's needed,
  covering all six question types, not just the two new ones.

No database migration is needed (full reasoning in Detailed Implementation).

### Every file this touches

| File | What changes |
|---|---|
| `backend/app/schemas/admin.py` | Widen the `type` field's Pydantic `pattern` regex on **both** `QuestionCreate` and `QuestionUpdate` to admit the two new type strings, plus two new validation branches in `QuestionCreate.validate_structure` |
| `backend/app/routers/admin.py` | `update_question` — PUT/POST validation-symmetry fix |
| `backend/app/services/game_service.py` | `calculate_score`, `record_answer`, `get_player_question_summary`, `get_host_question_summary` — new branches in each, plus 2–3 small new shared helper functions |
| `backend/app/websocket/gateway.py` | `_answer_reveal` — new branches; the `q_score_rows` query and `q_scores` dict in `_on_host_advance_impl` — widen to also carry `is_correct`; the per-player `QUESTION_RESULTS` emit in the same function — new `isCorrect` field |
| `frontend/admin/src/pages/QuestionEditorPage.tsx` | `FormState`, `questionToForm`, `formToPayload`, `QuestionForm`'s rendered fields, the read-only question-list preview |
| `frontend/host/src/pages/game/QuestionPage.tsx` | `typeLabel` map |
| `frontend/host/src/pages/game/ResultsPage.tsx` | Two new results-chart branches |
| `frontend/host/src/pages/game/GameOverPage.tsx` | `QuestionCard` — new per-type stat blocks; export `chooseWidth`/`buildBuckets` (currently unexported) so `ResultsPage.tsx` can reuse them |
| `frontend/host/src/types/game.ts` | New type-union members, new `AnswerReveal` variants, richer `config` shape, `HostQuestionSummaryItem` |
| `frontend/player/src/pages/game/QuestionPage.tsx` | Two new answer-capture branches |
| `frontend/player/src/pages/game/ResultsPage.tsx` | `describeAnswer` additions, the partial-credit "Close!" fix |
| `frontend/player/src/pages/game/GameOverPage.tsx` | `describePlayerAnswer` / `describeCorrectAnswer` additions |
| `frontend/player/src/types/game.ts` | New type-union members, new `PlayerAnswerReveal` variants, `QuestionSummaryItem`, `PlayerResultsPayload.isCorrect` |
| `tests/integration/scenarios/all_question_types.py` | New `QuestionSpec` entries for both new types, per this file's own docstring's 3-step recipe for adding a type |
| `tests/integration/engine/scoring.py` | New `compute_question_score()` cases mirroring the tiered-distance scoring — kept independent of the backend by design (see its docstring), so this is a **third** copy of the scoring math, not shared with `score_by_distance` |
| `tests/unit/` or `tests/integration/` (exact file TBD) | Structural-validation rejection tests for malformed `config`/`answer_data`, and a test for the PUT-validation-symmetry fix — no existing file is an obvious home (`tests/unit/` currently only has `test_auth.py`); confirm during implementation |
| `sample_games/*.json` | At least one new file exercising all six question types |

No database migration file is created.

## Alternatives

**Canvas type — what interaction, before settling on `click_region`:**
- *Free-draw / trace* — player draws a stroke or shape, scored against a reference path. Rejected:
  no existing pattern in this codebase for stroke-similarity scoring, and mobile drawing precision
  varies a lot by device — the hardest of the options to grade fairly.
- *Multi-marker drag-and-place* — the original shape of this idea: several labeled markers dragged
  from a tray onto zones on an image. Rejected in favor of a single target — it's a materially
  bigger build on every layer (authoring UI for N targets, a player tray UI, per-marker scoring
  aggregation, a richer results visualization) for a proportionally smaller gain over one target
  done well.
- *Numeric guess on a visual scale* (a scatter plot or number line) — the cleanest scoring of the
  options considered, but arguably under-uses Canvas; a plain slider input would do nearly the same
  job without one.
- **Chosen: single-target `click_region`.** Closest fit to this codebase (needs only a URL string
  in `config`, no new infrastructure), and the instructions' own MapTap example is a direct
  precedent for exactly this interaction.

**Second type — before settling on `numeric_estimate`:**
- *Ordering / ranking* — arrange a shuffled list into sequence. Rejected: drag-to-reorder on mobile
  is fiddly to build well, and partial-credit rules are unclear (one misplaced item can cascade).
- *Matching pairs* — connect two columns of items. Rejected: the interaction (drag lines / tap-to-
  pair on a phone) is trickier than it looks, and its scoring shape is close to what `multi_select`
  already does — not meaningfully new.
- *Rapid-fire recall* — same answer shape as an existing type, just a harder fixed timer. Rejected:
  the "new" part is entirely pacing, not interaction — it reads as a stricter timer mode on an
  existing type rather than a genuinely distinct one.
- **Chosen: `numeric_estimate`.** Cheapest to build of the options considered, and the first
  genuinely new *grading* shape in this codebase (continuous/distance-scored, vs. today's
  all-or-nothing or per-option-sum types).

**Image sourcing for `click_region` — URL vs. upload.** No file-upload pipeline exists anywhere in
this codebase today. Building one (storage, an upload endpoint, serving) was considered and
rejected as out of scope — real friction for a non-technical instructor without an already-hosted
image, but a large addition for a two-type feature to carry. Chosen: an admin-pasted image URL,
stored as a plain string in `config`.

**Partial-credit display fix — scope.** Considered keeping the fix narrowly scoped to just the two
new types, since the `multi_select` mislabeling is a pre-existing, unrelated bug. Rejected: it's the
identical root cause and identical fix either way (`PlayerResultsPayload` gaining a real `isCorrect`
field) — leaving `multi_select` out means shipping the fix for two types while knowingly leaving an
existing type in the same broken state.

**`click_region`'s host results visualization — three mechanisms considered:**
- *(A, chosen)* Bucket the tap position (plus its credit tier) into a coarse grid cell and reuse
  the existing Redis-tally mechanism (`increment_answer_dist`) unchanged, just with a richer key —
  producing a heatmap. Cheapest, and keeps this type's live results chart built the same way every
  other type's already is.
- *(B)* Read every player's individual answer directly from `SessionScore.answer_data` in MySQL at
  results time, to build a literal per-tap dot scatter instead of a heatmap. Not without precedent —
  `report_service.py` already reconstructs answer distributions this way for the offline HTML
  report, for a different reason (Redis state can expire for an older session). Rejected here
  because it would make this one type's *live* results chart work architecturally differently from
  every other type's, which all read from the same live Redis tally.
- *(C)* A new Redis data structure (e.g. a list of raw `x,y` pairs) instead of the existing
  hash-tally. Rejected: the most new surface area of the three for the smallest gain over (A) — a
  new `state_service.py` function, and new Redis keys that would need to be added to the existing
  session-cleanup path.

**`Question.type` as a database enum vs. a free string.** Considered converting `type` to a real
MySQL enum (matching how `grading_type` already works), which would let the database itself reject
an invalid or typo'd type string. Rejected: it would mean every future question type, forever,
needs its own Alembic migration just to join the allowed list — recreating exactly the friction the
current free-string design (enforced only at the Pydantic/application layer) appears built to
avoid. The type-safety gap this leaves is not new — it's the same level of protection the four
existing types already have.

## Detailed Implementation

### Verified locations (resolved by a goldfish-test read of the actual code)

- **Where the RESULTS-phase per-player payload is assembled**: `_on_host_advance_impl`'s
  `QUESTION` → `RESULTS` branch in `websocket/gateway.py`, inside the `for player in players:`
  loop that emits `QUESTION_RESULTS` to each player's `user:{id}` room. Immediately above that
  loop, `q_score_rows` bulk-selects `_Score.user_id, _Score.points_awarded` into
  `q_scores: dict[str, int]` — **not** `is_correct`. That query and dict both need widening; see
  "The `isCorrect` fix" below, which previously assumed this value was already available.
- **Where the new tests go**: `tests/integration/scenarios/all_question_types.py`'s own docstring
  gives the exact recipe — add a `QuestionSpec` there, add a matching case to
  `tests/integration/engine/scoring.py::compute_question_score()`, and `test_game_flow.py`'s
  parametrize picks it up automatically. That second file is a deliberately independent
  reimplementation of `calculate_score` (its own docstring: "kept intentionally independent of the
  backend source... if the two ever diverge, the test will catch the discrepancy") — so the
  tiered-distance scoring math needs its own copy there, separate from `score_by_distance`.
  Structural-validation and PUT-symmetry tests have no equally obvious existing home
  (`tests/unit/` currently has only `test_auth.py`) — that one is still open.

### Data shapes

**`click_region`:**
- `config` (client-safe): `{ "imageUrl": "<string>" }`
- `answer_data` (secret, ACCURACY only — `x`/`y`/radii are fractions of image width/height, 0–1,
  never pixels, since a question is authored once but played on screens of every size):
  ```json
  { "target": { "x": 0.42, "y": 0.61 },
    "fullCreditRadius": 0.03, "partialCreditRadius": 0.08, "partialCreditRatio": 0.5 }
  ```
- Player's submitted answer: `{ "x": 0.40, "y": 0.63 }`
- Scoring: Euclidean distance from the tap to `target`. Within `fullCreditRadius` → full
  `points_value`, correct. Within `partialCreditRadius` → `points_value × partialCreditRatio`, not
  correct. Beyond both → 0.

**`numeric_estimate`:**
- `config`: `{ "unit": "<string>" }` (optional; `{}` is valid)
- `answer_data` (ACCURACY only):
  ```json
  { "correctValue": 1969, "fullCreditTolerance": 0, "partialCreditTolerance": 3, "partialCreditRatio": 0.5 }
  ```
- Player's submitted answer: `{ "value": 1971 }`
- Scoring: same tiered-distance shape as `click_region`, one dimension instead of two —
  `distance = abs(value - correctValue)`, same full/partial/zero tiering.

**COMPLETENESS grading**, for either type, works exactly as it does for the four existing types:
any non-empty submission earns full `points_value`, via the same early-return already in
`calculate_score`. No new logic needed for that mode.

### Database

No migration. Column by column, from `backend/app/models/game.py` and `session.py`:

- `Question.type` is `String(50)` with no DB-level constraint — not an enum, no CHECK. The allowed
  list of types lives entirely in the Pydantic regex on `QuestionCreate.type`
  (`backend/app/schemas/admin.py`); the database itself stores any string.
- `Question.grading_type` *is* a MySQL `ENUM("ACCURACY", "COMPLETENESS")` — a new enum value would
  force a migration. Both new types stay inside the existing two modes, so this isn't triggered.
- `Question.config`, `Question.answer_data`, and `SessionScore.answer_data` are all `JSON` columns
  with no per-key DB schema — both new types' shapes live inside them; validation is a Pydantic-
  layer concern only.
- `Question.points_value` and `SessionScore.points_awarded` are already `Float`, from an earlier,
  unrelated migration (`003_float_points`) — which happens to be exactly what makes tiered partial
  credit (a fractional multiplier of `points_value`) work with no further schema change.
- `prompt`, `time_limit_seconds`, `order_index`, `game_id` are used identically to the existing four
  types.

The `isCorrect` fix (below) is a wire-payload change, not a schema change — `SessionScore.is_correct`
already exists as a column; the fix only adds it to a payload that previously omitted it.

### Backend

Two small shared helpers, since both new types score on the same tiered-distance shape and
`click_region`'s distribution key needs the same credit-tier logic in two different places:

```
FUNCTION score_by_distance(distance, full_band, partial_band, ratio, max_points):
    IF distance <= full_band:      RETURN (points=max_points, correct=true)
    IF distance <= partial_band:   RETURN (points=max_points * ratio, correct=false)
    ELSE:                          RETURN (points=0, correct=false)

FUNCTION credit_tier(distance, full_band, partial_band) -> "full" | "partial" | "miss"

FUNCTION bucket_click_region(x, y, tier, grid=0.05):
    # round(x/grid)*grid alone is not safe to stringify directly: verified in Python that e.g.
    # x=0.61 gives 0.6000000000000001 and x=0.3 gives 0.30000000000000004 (binary-float
    # imprecision), which would silently split what should be one coarse bucket into several
    # distinct dict keys — defeating the whole point of bucketing. Round the *string*, not just
    # the value, to a fixed number of decimals matching grid's precision (2 dp for grid=0.05):
    bx = round(round(x/grid)*grid, 2)
    by = round(round(y/grid)*grid, 2)
    RETURN f"{bx}_{by}:{tier}"
```

**1 — `backend/app/schemas/admin.py`** — two changes, in this order:

First, widen the `type` field's Pydantic `pattern` regex on **both** `QuestionCreate` and
`QuestionUpdate` from `^(multiple_choice|true_false|fill_in_the_blank|multi_select)$` to
`^(multiple_choice|true_false|fill_in_the_blank|multi_select|click_region|numeric_estimate)$`.
This has to land first: field-level validation runs before `validate_structure` (a
`mode="after"` model validator only invoked once every field already passed its own check), so
without this change every `POST`, `PUT`, or import of either new type 422s on the `type` field
itself — "String should match pattern" — before the branches added below are ever reached.

Second, `QuestionCreate.validate_structure` already checks `config`/`answer_data` shape per type,
for the four existing types, as a Pydantic `@model_validator`. Add two more branches:
```
IF type == "click_region":
    REQUIRE config.imageUrl is a non-empty string
    IF grading_type == ACCURACY:
        REQUIRE target.x, target.y each in [0, 1]
        REQUIRE fullCreditRadius > 0
        REQUIRE partialCreditRadius >= fullCreditRadius
        REQUIRE partialCreditRatio in [0, 1]

IF type == "numeric_estimate":
    IF grading_type == ACCURACY:
        REQUIRE correctValue is a number
        REQUIRE 0 <= fullCreditTolerance <= partialCreditTolerance
        REQUIRE partialCreditRatio in [0, 1]
```

**2 — `backend/app/routers/admin.py::update_question`** — the PUT/POST validation-symmetry fix.
Today this handler assigns whatever fields a PUT body sends with zero structural checking, unlike
`POST` (which goes through `validate_structure` above). Fix, applying to all six types:
```
question = load existing Question row      # unchanged

IF body.type OR body.grading_type OR body.config OR body.answer_data was sent:
    merged = { field: body.field IF SENT ELSE question.field
               FOR field IN [type, grading_type, prompt, config, answer_data,
                              time_limit_seconds, points_value] }
    TRY:
        QuestionCreate(**merged)            # reuses the validator above; result discarded
    CATCH ValidationError AS exc:
        RAISE HTTPException(422, f"Invalid question structure: {exc}")

... existing field-by-field assignment, unchanged ...
```
`grading_type` has to be in that trigger condition, not just the other three fields — the
`answer_data` structural rules only apply when `grading_type` is ACCURACY, so a PUT that flips
`grading_type` alone (leaving a stale `answer_data` from when the question was COMPLETENESS) is
exactly the kind of malformed save this fix needs to catch.

**3 — `backend/app/services/game_service.py::calculate_score`** — add:
```
IF type == "numeric_estimate":
    value = answer_data.value
    IF value missing: RETURN (0, false)
    d = abs(value - rules.correctValue)
    RETURN score_by_distance(d, rules.fullCreditTolerance, rules.partialCreditTolerance,
                              rules.partialCreditRatio, question.points_value)

IF type == "click_region":
    IF answer_data.x or .y missing: RETURN (0, false)
    d = euclidean((answer_data.x, answer_data.y), rules.target)
    RETURN score_by_distance(d, rules.fullCreditRadius, rules.partialCreditRadius,
                              rules.partialCreditRatio, question.points_value)
```
(`rules` = `question.answer_data` — a new local name introduced here for readability; the existing
branches in this function don't share a name like this, they call `question.answer_data.get(...)`
inline each time, so there's nothing to "match.")

**4 — `backend/app/services/game_service.py::record_answer`** — this function already computes a
`dist_key` per answer and writes it to Redis via `increment_answer_dist`, feeding the host's live
results chart. Add:
```
IF type == "numeric_estimate":
    dist_key = str(answer_data.value)              # same raw-value-as-key pattern fill_in_the_blank uses

IF type == "click_region":
    d = euclidean((answer_data.x, answer_data.y), question.answer_data.target)
    tier = credit_tier(d, question.answer_data.fullCreditRadius, question.answer_data.partialCreditRadius)
    dist_key = bucket_click_region(answer_data.x, answer_data.y, tier)

... existing increment_answer_dist(dist_key) call, unchanged ...
```
`HostResultsPayload.answerDistribution` (the live results chart's data) is a generic
`Record<string, number>` on the frontend — no backend change is needed anywhere else for the live
chart to receive these new keys; only this function needs to compute them.

**5 — `get_player_question_summary` and `get_host_question_summary`** (same file) — both build the
GAME_OVER payloads only (the live RESULTS-phase payload is separate, see #6/`isCorrect` below).
Each function has its *own*, independent `if/elif` chain building a `reveal` dict per type —
already true for the four existing types, and this duplication is pre-existing, not something this
work introduces. Add matching branches to both:
```
IF q_type == "numeric_estimate":
    reveal = {type: "numeric_estimate", correctValue, fullCreditTolerance, partialCreditTolerance}
IF q_type == "click_region":
    reveal = {type: "click_region", target, fullCreditRadius, partialCreditRadius}
```
`get_host_question_summary` additionally has its own `dist` block — a third, independent,
MySQL-based implementation of "extract a countable key from a raw stored answer" (distinct from
`record_answer`'s Redis-based version in #4, since this one reconstructs the distribution from
`SessionScore.answer_data` rows for the completed-game recap, not from a live tally). Add:
```
FOR each stored answer `ans` for this question:
    IF q_type == "numeric_estimate":
        dist[str(ans.value)] += 1
    IF q_type == "click_region":
        tier = credit_tier(distance(ans, target), fullCreditRadius, partialCreditRadius)
        dist[bucket_click_region(ans.x, ans.y, tier)] += 1
```
Share the `credit_tier`/`bucket_click_region` helpers between this and `record_answer` rather than
writing the bucketing math twice — this codebase already has a documented case of exactly that kind
of duplication drifting (`fill_in_the_blank`'s text-normalization differs slightly between
`record_answer` and this function today).

**6 — `backend/app/websocket/gateway.py::_answer_reveal`** — this builds the reveal for the live
RESULTS-phase payload (a fourth, separate copy of the same reveal-building idea as #5, just for the
in-game screen instead of game-over). Add the same two branches as #5's reveal blocks.
`_question_payload` (the question sent when it starts) needs no change — `config` already passes
through to clients generically, with no per-type filtering today.

**The `isCorrect` fix** — in `_on_host_advance_impl`'s `QUESTION` → `RESULTS` branch (see "Verified
locations" above), the `q_score_rows` bulk query currently selects only `_Score.user_id,
_Score.points_awarded` into `q_scores: dict[str, int]` — `is_correct` is **not** already fetched
here, so this needs a query change, not just a read of an existing value:
```
q_score_rows = SELECT user_id, points_awarded, is_correct     # add is_correct to the select
                FROM SessionScore WHERE session_id, question_id = this question

q_scores[user_id] = (points_awarded, is_correct)               # was points_awarded alone

... inside the per-player QUESTION_RESULTS emit:
payload.isCorrect = q_scores[uid].is_correct                   # NEW field
```

### Frontend — Admin

`frontend/admin/src/pages/QuestionEditorPage.tsx`. This file already has a `FormState` used by both
the add and edit forms, converted to/from a saved `Question` by `questionToForm`/`formToPayload`.

```
FormState += {
  clickImageUrl, clickTargetX, clickTargetY,            # target set via a click-to-place picker
  clickFullRadius, clickPartialRadius, clickPartialRatio,
  numericUnit, numericCorrectValue,
  numericFullTolerance, numericPartialTolerance, numericPartialRatio
}

FUNCTION questionToForm(q):
  ... existing branches, unchanged ...
  IF q.type == "click_region":    populate click* fields from q.config.imageUrl and q.answer_data.{target, fullCreditRadius, partialCreditRadius, partialCreditRatio}
  IF q.type == "numeric_estimate": populate numeric* fields from q.config.unit and q.answer_data.{correctValue, fullCreditTolerance, partialCreditTolerance, partialCreditRatio}

FUNCTION formToPayload(form):
  ... existing branches, unchanged ...
  IF form.type == "click_region":
    config = { imageUrl: form.clickImageUrl }
    answer_data = ACCURACY ? { target: {x, y}, fullCreditRadius, partialCreditRadius, partialCreditRatio } : {}
    points_value = form.pointsValue        # typed directly — unlike the existing four types, there's
                                            # no options array to derive it from
  IF form.type == "numeric_estimate":
    config = form.numericUnit ? { unit } : {}
    answer_data = ACCURACY ? { correctValue, fullCreditTolerance, partialCreditTolerance, partialCreditRatio } : {}
    points_value = form.pointsValue
```

`QuestionForm`'s rendered fields, additions:
- `click_region`: image-URL text input; a click-to-place picker over the rendered image (clicking
  it sets `target.x/y` as the click position's fraction of the rendered image's bounds); radius and
  ratio number inputs, shown only under ACCURACY.
- `numeric_estimate`: optional unit text input; correctValue/tolerance/ratio number inputs, shown
  only under ACCURACY.
- Both: unlike the four existing types (where the "Points value" field is hidden under ACCURACY and
  only shown under COMPLETENESS, since ACCURACY derives it from sub-option points), show it under
  both grading modes for these two types — there's no sub-option array to derive it from.

The read-only per-question list preview, additions:
- `click_region`: a small thumbnail of the image with the target marked.
- `numeric_estimate`: `"Correct: {correctValue} (full ±{fullCreditTolerance}, half ±{partialCreditTolerance})"`.

### Frontend — Host

`frontend/host/src/pages/game/QuestionPage.tsx` — the host never renders the answer-capture UI
(only the player does), so this only needs a label:
```
typeLabel += { click_region: "Click the Region", numeric_estimate: "Numeric Estimate" }
```

`frontend/host/src/pages/game/GameOverPage.tsx` — `chooseWidth` and `buildBuckets` (used below by
`ResultsPage.tsx`) are currently plain, unexported module-level functions — only
`GameOverPage` itself has `export default`. Add `export` to both so they're importable from
another file; this is a prerequisite for the `ResultsPage.tsx` change below, not just a `GameOverPage.tsx`-internal edit.

`frontend/host/src/pages/game/ResultsPage.tsx` — currently branches between a word cloud (for
`fill_in_the_blank`) and a bar chart (`buildBars`, for everything else). Add two more branches
before that fallback:
```
IF type == "numeric_estimate":
  render a histogram of submitted guesses with the correct value marked — reuse the now-exported
  chooseWidth/buildBuckets from GameOverPage.tsx (already-generic bucketing built for its
  score-distribution chart) instead of writing new bucketing logic.
ELSE IF type == "click_region":
  render a heatmap over the image (currentQuestion.config.imageUrl):
    FOR (key, count) IN answerDistribution:
      (bucketX, bucketY, tier) = parse(key)     # reverses bucket_click_region's key format
      draw a cell at (bucketX, bucketY), intensity ~ count, colored by tier
```

`frontend/host/src/pages/game/GameOverPage.tsx` — `QuestionCard`'s per-type recap is intentionally
more compact than the live results chart (it's replaying every question at once, not showing one
live). Add:
```
IF type == "numeric_estimate": show "Correct: {correctValue}" and the average submitted guess
IF type == "click_region":     show 3 rows — Full credit / Partial / Miss counts (reusing the
                                existing AnswerBar component, one row per outcome instead of per option)
```

`frontend/host/src/types/game.ts` additions:
```
QuestionPayload.type          += 'click_region' | 'numeric_estimate'
QuestionPayload.config        += { imageUrl?: string; unit?: string }
AnswerReveal                  += { type: 'click_region'; target: {x,y}; fullCreditRadius; partialCreditRadius }
                                | { type: 'numeric_estimate'; correctValue; fullCreditTolerance; partialCreditTolerance }
HostQuestionSummaryItem.type  += same two type strings
```

### Frontend — Player

`frontend/player/src/pages/game/QuestionPage.tsx` — this is the one file that actually captures the
answer. It already has one `if (currentQuestion.type === ...)` branch per existing type; add two
more:
```
IF type == "numeric_estimate":
  state: inputValue
  render <input type="number"> + a unit label if config.unit is set
  onSubmit -> submit({ value: Number(inputValue) })

IF type == "click_region":
  state: tapPoint = null
  onMount: load an Image from config.imageUrl, draw it on a <canvas> once loaded
  DO NOT use the native HTML5 Drag-and-Drop API — unreliable on mobile Safari/Chrome, and this is
  the phone-facing app. Use Pointer Events (pointerdown/pointerup) instead, which work for both
  touch and mouse.
  onTap(event):
    compute (px, py) relative to the RENDERED IMAGE's bounds inside the canvas — not the canvas
    element's own bounds, which can differ if the image is letterboxed (e.g. object-fit: contain
    with a mismatched aspect ratio)
    tapPoint = { x: px / renderedImageWidth, y: py / renderedImageHeight }   # tap again to reposition
  Before the image has finished loading, disable tapping (e.g. show a loading spinner) — a tap
  against an unloaded image has no meaningful rendered bounds to compute a fraction against.
  Submit is enabled once tapPoint is set -> submit({ x: tapPoint.x, y: tapPoint.y })
```

`frontend/player/src/pages/game/ResultsPage.tsx` — two changes: the partial-credit display fix, and
two new `describeAnswer` branches.
```
FUNCTION outcome(isCorrect, yourPoints, isCompleteness):
  IF isCompleteness: "recorded"
  IF isCorrect:      "Correct!"          # green — unchanged from today
  IF yourPoints > 0: "Close!"            # amber — NEW state
  ELSE:              "Incorrect"         # red

describeAnswer additions:
  numeric_estimate: `${lastAnswerData.value} ${config.unit ?? ''}`
  click_region:      `tapped near (${round(x,2)}, ${round(y,2)})`
```

`frontend/player/src/pages/game/GameOverPage.tsx` — `describePlayerAnswer` / `describeCorrectAnswer`
additions. This screen's own correctness check is already fixable without any payload change, since
`QuestionSummaryItem` already carries `maxPoints`: replace its existing `pointsAwarded > 0` check
with `pointsAwarded === maxPoints ? correct : pointsAwarded > 0 ? close : incorrect`.
```
describePlayerAnswer  += numeric_estimate: playerAnswer.value | click_region: (playerAnswer.point.x, .y)
describeCorrectAnswer += numeric_estimate: answerReveal.correctValue | click_region: omit — no clean one-line form for a 2D target
```

`frontend/player/src/types/game.ts` additions:
```
QuestionPayload.type            += the two new type strings
QuestionPayload.config          += { imageUrl?: string; unit?: string }
PlayerAnswerReveal              += the two new reveal shapes (mirrors host's AnswerReveal above)
QuestionSummaryItem.type        += same two type strings
QuestionSummaryItem.playerAnswer += { value?: number; point?: {x: number, y: number} }
PlayerResultsPayload            += { isCorrect: boolean }   # NEW — the wire change that enables "Close!"
```

### Export / import

No JSON bundle format change — both new types' `config`/`answer_data` are plain JSON, and
`export_game`/`import_game` (`backend/app/routers/admin.py`) round-trip whatever's there under the
existing `"version": 1"`.

### Sample games and tests (T5/T6) — implemented

- T6 requires every sample game to include at least one question of every supported type — that now
  means all **six** types, not just the two new ones, for any sample game created going forward.
  Done: `sample_games/world_trivia_mixed.json`, all six types, validated against
  `QuestionCreate` directly. Its `click_region` image is a `placehold.co` placeholder (confirmed
  live) — swap for a real hosted image before running it with an actual class.
- `tests/unit/test_question_validation.py` (new file): structural-validation rejection tests for
  malformed `click_region`/`numeric_estimate` `config`/`answer_data`, tests that the widened
  `type` pattern itself accepts both new strings, and PUT-validation-symmetry tests (including
  the `multi_select` case, since the fix applies to all six types) — all against the real
  FastAPI app with a mocked DB session, mirroring `test_auth.py`'s existing pattern. 16/16 pass.
- `tests/integration/scenarios/all_question_types.py`: new `TIERED_TYPES` scenario covering
  `numeric_estimate` and `click_region` under both grading modes (full/partial/miss/skip), plus a
  `multi_select` question — the only scenario in this file to exercise `multi_select` at all,
  needed to test the `isCorrect` regression case below.
- `PlayerResultsPayload.isCorrect` regression test: `run_game` / `run_game_with_timer_expiry`
  (`tests/integration/engine/orchestrator.py`) now also return each player's per-question
  `question_results` payloads (previously awaited and discarded), and
  `test_game_flow.py::_assert_is_correct_matches` checks `isCorrect` against a new
  `compute_is_correct()` in `engine/scoring.py` for every question in every scenario — covering
  `multi_select`, `click_region`, and `numeric_estimate` across `TIERED_TYPES` and every other
  registered scenario.
- Discovered along the way: `engine/scoring.py`'s `compute_question_score` and `_build_reveal`
  had no `multi_select` branch at all before this work (see Known open risks) — added both.

### Known open risks — not yet resolved, worth a decision before or during implementation

- **The heatmap's bucket grid size (`grid=0.05` above) is an unexamined constant** that doesn't
  scale with a question's own radius values. A tightly-scored question (small `fullCreditRadius`)
  would render coarser than its actual scoring precision; a loosely-scored one gets needlessly noisy
  buckets. Likely fix: scale the grid size off the question's own `fullCreditRadius`/
  `partialCreditRadius` rather than using a fixed global constant.
- **The admin form's radius inputs have no visual preview.** The click-to-place picker upgrade only
  covers the target *point* — the radius and ratio values are still bare number inputs, so an admin
  can't see how large `0.03` actually looks against their image without playing the question
  themselves.
- **Partially resolved:** `ClickRegionPicker` (`QuestionEditorPage.tsx`) now shows a clear error
  ("This URL is blocked or couldn't be loaded — please choose another image...") instead of a
  bare broken-image icon when the `<img>` fires `onerror` — confirmed against a real dead URL
  (worldatlas.com's hotlink protection returns a Cloudflare challenge page instead of image
  bytes for any cross-origin `<img>` request). Still open: this only catches it while the admin
  has the picker open with that URL already typed in — there's still no check *on save*, so a
  URL that's live while authoring but goes dead later is only discovered live during a game.
- **Tolerance/radius calibration for both types is entirely on whoever authors the question**, with
  no guardrail beyond the structural validation in #1 (which checks shape, not whether the numbers
  make sense together). Worth a line of help text in the admin form; no code fix planned.
- **Partially resolved during implementation:** `calculate_score`'s `numeric_estimate` and
  `click_region` branches now guard against wrong-typed values too, not just missing ones
  (`isinstance(value, (int, float))` / `isinstance(x, ...)`, falling through to `(0, false)`
  rather than raising). That closes the internal-crash risk inside `calculate_score` itself.
  Still genuinely open: neither type gets `multi_select`'s stronger treatment — an explicit
  `on_submit_answer`-level rejection with a clear error message before scoring ever runs. No
  code fix planned for that gap unless a decision is made to match `multi_select`'s guard.

- **The test engine had zero `multi_select` coverage before this work** — `compute_question_score`
  and `_build_reveal` in `tests/integration/engine/scoring.py` had no `multi_select` branch at
  all, despite it being one of the four pre-existing types, so no scenario in
  `all_question_types.py` ever exercised it. This surfaced only because the spec's own
  `isCorrect` regression-test requirement needed a `multi_select` question to check it against;
  both functions and `TIERED_TYPES` now cover it (see Sample games and tests, below).

- **`run_game` / `run_game_with_timer_expiry` (`tests/integration/engine/orchestrator.py`) now
  return `(game_over_payloads, question_results_payloads)` instead of just the former.** The
  `isCorrect` field lives on the live RESULTS-phase `question_results` socket payload, not on
  `game_over` — the orchestrator already waited for that event but discarded it, so there was no
  way to assert against it without capturing it. Both existing call sites in `test_game_flow.py`
  were updated to unpack the tuple.

- **`ResultsPage.tsx`'s `numeric_estimate` histogram needed a domain-shift adapter, not a direct
  reuse of `buildBuckets`.** `buildBuckets` assumes a 0-based integer range (built for score
  distributions); a numeric-estimate domain usually isn't (e.g. a "what year" guess near 1969,
  nowhere close to 0). `NumericHistogram` now shifts values by the domain's own minimum before
  bucketing and shifts bucket labels back for display, reusing `buildBuckets`'s actual algorithm
  rather than duplicating it — see the component for the exact adapter.

## Verification

- `pytest` (`tests/unit/`, `tests/integration/`) covering both new types' scoring, the PUT
  validation fix, and the `isCorrect` payload fix (including the `multi_select` regression case).
- Import a `sample_games/*.json` file containing all six types through the Admin UI and via
  `POST /admin/games/import`; confirm both succeed and that exporting it again round-trips unchanged.
- A manual run-through on an actual phone (not just desktop) for the canvas tap interaction: create
  a room, run a game containing both new types, confirm the host's live results render correctly for
  both, that the "Close!" state actually appears for a genuinely partial-credit answer, and that the
  game-over recap renders correctly for both.
