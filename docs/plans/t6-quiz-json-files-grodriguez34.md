# T6 Sample Quiz Game JSON Files (grodriguez34)

## Problem

`instructions.md` T6 requires each team member to commit **two** game JSON files under
`sample_games/`:
- one suitable for a classroom and one for a party;
- **each game** with at least one question of every supported type (T6's table lists the
  original four; the T7 row adds the new two for at least one game);
- **each game** with questions using both grading modes (T6: "Each game includes questions using
  both `ACCURACY` and `COMPLETENESS`"). This is a per-game requirement, not per-type: a game
  needs both modes somewhere, not every type in both modes;
- at least one game using the team's T7 types (`click_region`, `numeric_estimate`);
- each importing cleanly via the Admin UI or API (the API import is what Validation step 2
  exercises; the Admin UI uploads to the same endpoint).

This spec covers team member **grodriguez34**'s two files.

The existing T7 sample files have a flaw these must avoid. `world_trivia_mixed.json` and
`yli2544_party_music_and_movies.json` give their `click_region` image as the legacy
`config.imageUrl`. The importer still accepts that (a carve-out for pre-T8 files), but since T8
the player app only reads `config.image`. For those questions the player sees "No image
configured for this question" and cannot answer
(`frontend/player/src/pages/game/QuestionPage.tsx`, the `click_region` branch). An import that
"succeeds" is therefore not proof that a file is playable.

## Technical Plan

Two new files:
- `sample_games/grodriguez34_computer_hardware.json`, the classroom game "Computer Hardware
  Fundamentals".
- `sample_games/grodriguez34_sports_challenge.json`, the party game "Sports Challenge".

Each has 12 questions, **10 `ACCURACY` + 2 `COMPLETENESS`, covering all six types**
(`multiple_choice`, `true_false`, `fill_in_the_blank`, `multi_select`, `click_region`,
`numeric_estimate`). T6 only requires the T7 types in one file. Both include them because
`docs/plans/new-question-types.md` says sample games going forward cover all six.

Format rules:
- `"version": 1`, the only version the server accepts (`_SUPPORTED_IMPORT_VERSION` in
  `backend/app/routers/admin.py`).
- Options use the post-T8 object form `{"type": "text", "value": "..."}`.
- `click_region` images are embedded as `config.image = {"data": <raw base64>, "contentType":
  "image/png"}`. No legacy shapes anywhere, so nothing relies on the import-only legacy paths.

Content rules (added after mean-review, which found that 5 of the 6 `ACCURACY` option questions put
the answer in a guessable position):
- **Answer positions vary.** Correct `ACCURACY` multiple-choice answers:
  - Hardware Q1/Q4/Q10: C / B / D.
  - Sports Q1/Q4/Q10: C / A / B.
- **Multi-select correct options are interleaved,** never a block at the top or bottom:
  - Hardware Q5: `[-1, 1, 1, -1, 1]`.
  - Sports Q5: `[1, -1, 1, 1, -1]`.

  The two keys differ, so the pattern doesn't carry over between games.
- **True/false is balanced per game.** Each game has one true and one false `ACCURACY` statement.
  - Hardware: Q2 true, Q7 false.
  - Sports: Q2 true, Q8 false. Sports Q8 is now "In the NBA, the basketball rim is 12 feet above
    the floor." It is false (10 ft) and replaces the earlier true golf-on-the-Moon statement.

Validation step 1 enforces these rules.

Each `click_region` image is a 600×600 PNG drawn by a throwaway Pillow script from named
constants. The script derives `answer_data.target` from the same constants it draws with,
asserts it matches this spec, and fills the image data into the JSON. The images are unlabeled,
so the picture does not give the answer away.

Validation uses the **real** backend validator (`QuestionCreate` / `GameCreate` imported from
`.venv`), not a reimplementation. It adds checks the validator does not do:
- `points_value` is consistent with the answer points;
- coverage and counts are correct;
- the image dimensions, size and target pixel are right.

Then comes a live import plus export round-trip, and a manual run on a phone.

Only the two JSON files are committed. The generator and validation scripts live in the session
scratchpad.

## Alternatives

- **Keep `config.imageUrl` like the earlier T6 files.** Rejected: it imports but cannot be
  played (see Problem).
- **Build the `click_region` questions in the Admin editor and copy them out of Export JSON.**
  Rejected as the primary path: the target would be hand-placed by clicking, so it can't be
  reproduced or asserted, and a stock photo tends to be large and non-square. A script gives an
  exact target and a tiny file.
- **Embed a real public-domain photo or map.** Rejected: larger base64, target coordinates
  measured by hand, and licensing to track.
- **Non-square images.** Rejected: scoring measures Euclidean distance on *normalized* x/y
  (`math.dist` in `game_service.calculate_score`). On a non-square image the credit zone is an
  ellipse in pixel space. Square images make normalized distance proportional to pixel distance.
- **Labeled diagrams.** Rejected: a "CPU" label on the socket gives the answer away.
  Recognizing a component by its shape is the actual hardware skill being tested.
- **Reimplement the validator in plain Python (the approach of
  `docs/plans/t6-quiz-json-files-yli2544.md`).** Rejected. That spec's worry was import-time
  side effects, but `backend/app/schemas/admin.py` imports only `pydantic` and the standard
  library, and `backend/app/__init__.py` / `backend/app/schemas/__init__.py` are empty.
  `from app.schemas.admin import QuestionCreate, GameCreate` was confirmed to succeed from
  `.venv` (pydantic 2.13.5). A reimplementation also drifts: that one predates T8's image rules.
- **"Which country has won the most men's World Cups?"** Rejected in favor of "who hosted the
  first World Cup in 1930?": the 2026 tournament could have changed or tied the record.
- **Plain-string options.** They would still import, via `_normalize_legacy_options`, but the
  object form is what `export_game` emits. Using it makes the import→export round-trip an exact
  match.
- **Palette-mode PNG.** Rejected: quantization can shift exact RGB values, which would break
  the pixel-color assertion. RGB with `optimize=True` is small enough for flat-color drawings.

## Detailed Implementation

### Schema facts this relies on (verified in code)

- **Envelope** (`import_game`, `backend/app/routers/admin.py`):
  - `format` must equal `"buzzer/game"` and `version` must equal `1`.
  - `game` goes through `GameCreate` (`extra="forbid"`; `title` 1–255, `description` ≤ 5000,
    `max_players` 1–500).
  - Each question goes through `QuestionCreate.model_validate(q, context={"import": True})`.
  - The first failure aborts the import with 422 `"Question N invalid: …"`.
- **Question keys** (`QuestionCreate`, `extra="forbid"`): `type, grading_type, prompt,
  prompt_image, config, answer_data, time_limit_seconds (2–300), points_value (0–100000),
  order_index`. These files use exactly `type, grading_type, prompt, config, answer_data,
  time_limit_seconds, points_value`. They omit `prompt_image` (optional) and `order_index`
  (the importer assigns order from array position).
- **Structure rules** (`validate_structure`). The `answer_data` rules apply only to `ACCURACY`;
  the `config` rules always apply.
  - MC / MS options: ≥ 2 items, each `{type:"text", value:<non-empty>}`.
  - MC `answer_points` ≥ 0; MS allows negatives. Either way, one entry per option.
  - TF `answer_points` has exactly the keys `"true"` and `"false"`.
  - FIB needs `acceptedAnswers` (non-blank strings), `answerPoints` of the same length (≥ 0),
    and `editDistance` (int ≥ 0).
  - `click_region` `config.image`:
    - `data` is non-empty and valid base64;
    - `contentType` ∈ {png, jpeg, gif, webp};
    - it decodes to ≤ 5 MB.

    Under ACCURACY it also needs `target.x`/`target.y` ∈ [0,1], `fullCreditRadius > 0`,
    `partialCreditRadius ≥ fullCreditRadius`, and `partialCreditRatio` ∈ [0,1].
  - `numeric_estimate` needs `correctValue` (a number),
    `0 ≤ fullCreditTolerance ≤ partialCreditTolerance`, and `partialCreditRatio` ∈ [0,1].
- **Scoring** (`calculate_score`, `backend/app/services/game_service.py`). Nothing validates
  `points_value` against the answer points, and correctness depends on it:
  - MC / TF: "correct" iff the chosen option's points `== points_value`.
  - FIB: best matching entry `≥ points_value`. Matching is case- and whitespace-insensitive,
    Levenshtein distance `≤ editDistance`.
  - MS: `max(0, sum of selected) ≥ points_value`.
  - T7 types: within the full band → `points_value`, correct. Within the partial band →
    `points_value × partialCreditRatio`, not correct (the player sees "Close!"). Otherwise 0.
  - T7 distances and bands (`score_by_distance`):
    - `numeric_estimate`: distance is **absolute**, `abs(value − correctValue)`, never relative
      or percentage.
    - `click_region`: distance is Euclidean on normalized coordinates.
    - Both bands are **inclusive** (`distance <= band`). Float rounding matters at the edge: a
      guess of `26` for `26.2` gives a distance of `0.1999999999999993`, which is `<= 0.2`, so
      it earns full credit.
  - `COMPLETENESS`: any non-empty answer → full `points_value`.
- **Player result banner** (`frontend/player/src/pages/game/ResultsPage.tsx`, `outcome()`):
  - "Answer recorded!" when the reveal type is `completeness`;
  - otherwise "Correct!" when the server's `isCorrect` is true;
  - otherwise "Close!" when `yourPoints > 0`;
  - otherwise "Incorrect".

  So a partial-band tap or guess shows "Close!". This was confirmed in source, because
  `frontend/player/src/pages/CLAUDE.md` described the pre-T7 behavior ("Correct!" whenever
  `yourPoints > 0`) until it was corrected alongside this spec revision.
- **`COMPLETENESS` questions with `answer_data: {}` are safe on every reveal, results and
  game-over path** (verified in source after the Goldfish test). The four `COMPLETENESS` questions
  here (a `multi_select` and a `numeric_estimate` in File 1; a `multiple_choice` and a
  `numeric_estimate` in File 2) never cause a read of `correctValue`, `answer_points` or any other
  `answer_data` key:
  - **Answer reveal.** All three copies return `{"type": "completeness"}` *before* any per-type
    branch: `_answer_reveal` in `backend/app/websocket/gateway.py` (sent in `question_results`),
    and the inline reveals in `get_player_question_summary` and `get_host_question_summary`
    (`backend/app/services/game_service.py`, sent in `game_over`). The `numeric_estimate` branches
    that read `correctValue` are never reached, and they use `.get()` anyway.
  - **Scoring and distribution.** `calculate_score` returns full `points_value` with
    `is_correct=True` for `COMPLETENESS` before any type-specific code. The distribution builders
    in `record_answer` (live, in Redis) and `get_host_question_summary` (game over, from MySQL) key a
    `numeric_estimate` answer by `str(value)` and an MC/MS answer by option index. Neither reads
    `answer_data` for those types. Only `click_region` reads it, and for `COMPLETENESS` that path
    uses tier `"any"` instead of computing one.
  - **Host results screen** (`frontend/host/src/pages/game/ResultsPage.tsx`):
    - `numeric_estimate` renders `NumericHistogram` with `correctValue = null` when the reveal type
      isn't `numeric_estimate`. The histogram then has no green "correct" bucket and no
      "Correct value" line.
    - `COMPLETENESS` MC/MS fall through `buildBars` to its "completeness (non-FITB)" branch: one
      bar per option, `correct: null`.
  - **Host game-over** (`frontend/host/src/pages/game/GameOverPage.tsx`):
    - `numeric_estimate` shows only "average guess" when the reveal isn't `numeric_estimate`.
    - MC/MS option bars all render as not-correct (`isCorrectIndex` returns false for a
      `completeness` reveal).
  - **Player game-over** (`frontend/player/src/pages/game/GameOverPage.tsx`): `QuestionRow` sets
    `isCompleteness` from the reveal type. It shows a neutral "●" and skips
    `describeCorrectAnswer` entirely.

  Step 3 still checks each of these screens on a real device, because the source reading covers
  logic, not rendering.
- **Prompt sanitizing on import** (`import_game`): each `prompt` goes through
  `bleach.clean(prompt, tags=["b","i","br","u"], attributes={}, strip=True)` before storage.
  Checked against the `.venv` bleach: apostrophes, double quotes, parentheses and em dashes pass
  through unchanged, but `&`, `<` and `>` come back as `&amp;`, `&lt;` and `&gt;`. A prompt
  containing any of those three characters would therefore fail the exact round-trip in step 2
  and display escaped. **Prompts in these files must not contain `&`, `<` or `>`.** Validation
  step 1 enforces this. `description`, `config` and `answer_data` are not sanitized.
- **Player input facts:**
  - FIB honours `config.maxLength` (default 100).
  - `numeric_estimate` uses `<input type="number">` with no `step` attribute, submitted via
    `Number(inputValue)`, so decimals like `26.2` work.
  - `config.unit` is shown next to the input.
  - MC option buttons are colored from `OPTION_COLORS` in
    `frontend/player/src/pages/game/QuestionPage.tsx`, which has **8** entries and is indexed
    `i % OPTION_COLORS.length`. The 6-option sports `COMPLETENESS` MC question and the 5-option MS
    questions therefore render without unstyled buttons. MS uses its own toggle styling, not this
    palette.

### `points_value` rule (enforced by validation step 1)

| Case | `points_value` must equal |
|---|---|
| MC / TF / FIB, ACCURACY | `max(answer_points)` / `max(answerPoints)` = **1.0** |
| MS, ACCURACY | sum of positive `answer_points` = **3.0** |
| `click_region` / `numeric_estimate`, ACCURACY | **2.0** (typed directly; there are no per-option points) |
| any `COMPLETENESS` | **1.0**, with `answer_data: {}` |

### File 1: `sample_games/grodriguez34_computer_hardware.json`

`"<BASE64:motherboard>"` is a placeholder the generator script replaces (see Images). Everything
else is final content.

```json
{
  "format": "buzzer/game",
  "version": 1,
  "game": {
    "title": "Computer Hardware Fundamentals",
    "description": "An introductory classroom quiz on computer hardware: processors, memory, storage, and motherboard components. Includes a tap-the-component diagram question and a year-estimate question.",
    "max_players": 150
  },
  "questions": [
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Which component fetches, decodes, and executes program instructions?",
      "config": { "options": [
        { "type": "text", "value": "RAM" },
        { "type": "text", "value": "Power supply (PSU)" },
        { "type": "text", "value": "CPU" },
        { "type": "text", "value": "Hard disk drive" }
      ] },
      "answer_data": { "answer_points": [0, 0, 1, 0] },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "Data stored in RAM is lost when the computer loses power.",
      "config": {},
      "answer_data": { "answer_points": { "true": 1, "false": 0 } },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "ACCURACY",
      "prompt": "What does the acronym GPU stand for?",
      "config": { "maxLength": 40 },
      "answer_data": { "acceptedAnswers": ["Graphics Processing Unit"], "answerPoints": [1], "editDistance": 2 },
      "time_limit_seconds": 25,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Which of these has the lowest access latency?",
      "config": { "options": [
        { "type": "text", "value": "L2 cache" },
        { "type": "text", "value": "CPU registers" },
        { "type": "text", "value": "NVMe SSD" },
        { "type": "text", "value": "Main memory (DRAM)" }
      ] },
      "answer_data": { "answer_points": [0, 1, 0, 0] },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multi_select",
      "grading_type": "ACCURACY",
      "prompt": "Which of these are non-volatile storage (they keep their data without power)? Select all that apply.",
      "config": { "options": [
        { "type": "text", "value": "DRAM main memory" },
        { "type": "text", "value": "Solid-state drive (SSD)" },
        { "type": "text", "value": "USB flash drive" },
        { "type": "text", "value": "CPU L1 cache" },
        { "type": "text", "value": "Hard disk drive (HDD)" }
      ] },
      "answer_data": { "answer_points": [-1, 1, 1, -1, 1] },
      "time_limit_seconds": 25,
      "points_value": 3.0
    },
    {
      "type": "click_region",
      "grading_type": "ACCURACY",
      "prompt": "This is a simplified motherboard. Tap the CPU socket.",
      "config": { "image": { "data": "<BASE64:motherboard>", "contentType": "image/png" } },
      "answer_data": {
        "target": { "x": 0.5, "y": 0.3167 },
        "fullCreditRadius": 0.1,
        "partialCreditRadius": 0.15,
        "partialCreditRatio": 0.5
      },
      "time_limit_seconds": 30,
      "points_value": 2.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "A solid-state drive (SSD) stores data on spinning magnetic platters.",
      "config": {},
      "answer_data": { "answer_points": { "true": 0, "false": 1 } },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "numeric_estimate",
      "grading_type": "ACCURACY",
      "prompt": "In what year did Intel release the 4004, the first commercially available single-chip microprocessor?",
      "config": { "unit": "" },
      "answer_data": { "correctValue": 1971, "fullCreditTolerance": 0, "partialCreditTolerance": 3, "partialCreditRatio": 0.5 },
      "time_limit_seconds": 20,
      "points_value": 2.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "ACCURACY",
      "prompt": "CPU clock speed is measured in which unit?",
      "config": { "maxLength": 20 },
      "answer_data": { "acceptedAnswers": ["hertz", "Hz", "herz", "kilohertz", "kHz", "megahertz", "MHz", "megaherz", "mega hertz", "gigahertz", "GHz", "gigaherz", "giga hertz", "cycles per second"], "answerPoints": [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], "editDistance": 0 },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Most modern NVMe SSDs plug into which motherboard slot?",
      "config": { "options": [
        { "type": "text", "value": "VGA" },
        { "type": "text", "value": "IDE" },
        { "type": "text", "value": "PS/2" },
        { "type": "text", "value": "M.2" }
      ] },
      "answer_data": { "answer_points": [0, 0, 0, 1] },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multi_select",
      "grading_type": "COMPLETENESS",
      "prompt": "Which of these have you personally done? Select all that apply.",
      "config": { "options": [
        { "type": "text", "value": "Built a PC from parts" },
        { "type": "text", "value": "Added or upgraded RAM" },
        { "type": "text", "value": "Installed a storage drive" },
        { "type": "text", "value": "Installed a graphics card" },
        { "type": "text", "value": "None of these" }
      ] },
      "answer_data": {},
      "time_limit_seconds": 25,
      "points_value": 1.0
    },
    {
      "type": "numeric_estimate",
      "grading_type": "COMPLETENESS",
      "prompt": "How many computing devices (laptops, phones, tablets, consoles, etc.) do you personally own?",
      "config": { "unit": "devices" },
      "answer_data": {},
      "time_limit_seconds": 20,
      "points_value": 1.0
    }
  ]
}
```

### File 2: `sample_games/grodriguez34_sports_challenge.json`

`"<BASE64:halfcourt>"` is a placeholder the generator script replaces (see Images). Everything
else is final content.

```json
{
  "format": "buzzer/game",
  "version": 1,
  "game": {
    "title": "Sports Challenge",
    "description": "A fun, fast sports trivia game for parties: soccer, basketball, football, and more. Includes a tap-the-court question and a distance-estimate question.",
    "max_players": 150
  },
  "questions": [
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "How many players does each team have on the field in a standard soccer match?",
      "config": { "options": [
        { "type": "text", "value": "9" },
        { "type": "text", "value": "10" },
        { "type": "text", "value": "11" },
        { "type": "text", "value": "12" }
      ] },
      "answer_data": { "answer_points": [0, 0, 1, 0] },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "Michael Jordan played professional minor-league baseball.",
      "config": {},
      "answer_data": { "answer_points": { "true": 1, "false": 0 } },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "ACCURACY",
      "prompt": "Which country hosted the first FIFA World Cup, in 1930?",
      "config": { "maxLength": 30 },
      "answer_data": { "acceptedAnswers": ["Uruguay"], "answerPoints": [1], "editDistance": 1 },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "In which sport is a shuttlecock used?",
      "config": { "options": [
        { "type": "text", "value": "Badminton" },
        { "type": "text", "value": "Tennis" },
        { "type": "text", "value": "Squash" },
        { "type": "text", "value": "Table tennis" }
      ] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "multi_select",
      "grading_type": "ACCURACY",
      "prompt": "Which of these sports are played with a net dividing the two sides? Select all that apply.",
      "config": { "options": [
        { "type": "text", "value": "Tennis" },
        { "type": "text", "value": "Soccer" },
        { "type": "text", "value": "Volleyball" },
        { "type": "text", "value": "Badminton" },
        { "type": "text", "value": "Basketball" }
      ] },
      "answer_data": { "answer_points": [1, -1, 1, 1, -1] },
      "time_limit_seconds": 25,
      "points_value": 3.0
    },
    {
      "type": "numeric_estimate",
      "grading_type": "ACCURACY",
      "prompt": "How long is a marathon, in miles?",
      "config": { "unit": "miles" },
      "answer_data": { "correctValue": 26.2, "fullCreditTolerance": 0.2, "partialCreditTolerance": 2, "partialCreditRatio": 0.5 },
      "time_limit_seconds": 20,
      "points_value": 2.0
    },
    {
      "type": "click_region",
      "grading_type": "ACCURACY",
      "prompt": "Here's a basketball half-court. Tap the center of the free-throw line!",
      "config": { "image": { "data": "<BASE64:halfcourt>", "contentType": "image/png" } },
      "answer_data": {
        "target": { "x": 0.5, "y": 0.415 },
        "fullCreditRadius": 0.08,
        "partialCreditRadius": 0.15,
        "partialCreditRatio": 0.5
      },
      "time_limit_seconds": 20,
      "points_value": 2.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "In the NBA, the basketball rim is 12 feet above the floor.",
      "config": {},
      "answer_data": { "answer_points": { "true": 0, "false": 1 } },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "ACCURACY",
      "prompt": "The Stanley Cup is the championship trophy of which sport?",
      "config": { "maxLength": 30 },
      "answer_data": { "acceptedAnswers": ["hockey", "ice hockey"], "answerPoints": [1, 1], "editDistance": 1 },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "How many points is a touchdown worth in American football, before the extra point?",
      "config": { "options": [
        { "type": "text", "value": "3" },
        { "type": "text", "value": "6" },
        { "type": "text", "value": "7" },
        { "type": "text", "value": "2" }
      ] },
      "answer_data": { "answer_points": [0, 1, 0, 0] },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "COMPLETENESS",
      "prompt": "Which sport do you most enjoy watching?",
      "config": { "options": [
        { "type": "text", "value": "Soccer" },
        { "type": "text", "value": "Basketball" },
        { "type": "text", "value": "American football" },
        { "type": "text", "value": "Baseball" },
        { "type": "text", "value": "Tennis" },
        { "type": "text", "value": "Other" }
      ] },
      "answer_data": {},
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "numeric_estimate",
      "grading_type": "COMPLETENESS",
      "prompt": "Roughly how many hours of sports do you watch in a typical week?",
      "config": { "unit": "hours" },
      "answer_data": {},
      "time_limit_seconds": 20,
      "points_value": 1.0
    }
  ]
}
```

### Fact sources

Re-check each fact once before committing. The content is user-facing, and no validator checks
it.

| Claim | Answer | Source |
|---|---|---|
| Intel 4004 release year | 1971 (November) | Intel corporate history, "The Story of the Intel 4004"; Wikipedia "Intel 4004" |
| RAM is volatile; SSD has no moving parts; register < L2 < DRAM < SSD latency; NVMe SSDs usually M.2 | standard textbook facts | Patterson & Hennessy, *Computer Organization and Design*, memory-hierarchy chapter |
| Clock speed unit | hertz (GHz) | SI unit of frequency |
| Soccer players per side | 11 | IFAB Laws of the Game, Law 3 |
| Michael Jordan minor-league baseball | Birmingham Barons (Chicago White Sox AA), 1994 | Wikipedia "Michael Jordan", Baseball career section |
| First World Cup host | Uruguay, 1930 | FIFA, "1930 FIFA World Cup Uruguay" |
| Shuttlecock sport | Badminton | BWF Laws of Badminton |
| Marathon distance | 26.2 mi (42.195 km) | World Athletics competition rules |
| NBA rim height (statement is **false**) | 10 ft (3.05 m), not 12 ft | NBA Official Rules, Rule 1 (Court Dimensions — Equipment); FIBA Official Basketball Rules agree (3.05 m) |
| Stanley Cup | ice hockey (NHL) | NHL |
| Touchdown value | 6 points | NFL Rulebook, Rule 11 |

### Images

The generator is a Python script in the session scratchpad, not committed. It runs with the
**local** Python (`python3`), which has Pillow 12.3.0; Pillow is not in `backend/requirements.txt`
or `.venv`. Run it from the **repository root** (`python3 <scratchpad>/generate.py`); its paths
(the spec and `sample_games/`) are relative to the root. It:
1. draws each image with `PIL.ImageDraw` on `Image.new("RGB", (600, 600), BG)`;
2. saves it as PNG with `optimize=True`, **RGB mode, not palette mode**;
3. computes `target = {"x": round(TX / 600, 4), "y": round(TY / 600, 4)}` from the same `TX, TY`
   constants used to draw the target feature. It asserts that this equals the parsed
   `click_region` question's `answer_data["target"]` from step 5 below. The script has **no**
   hard-coded copy of the target; the spec's JSON block is the only place the target is written.
   So the image is drawn before the JSON is parsed, but this assertion runs after;
4. base64-encodes the PNG bytes (`base64.b64encode(...).decode("ascii")`, no `data:` prefix);
5. reads the file content **by parsing this spec file**, not from a copy pasted into the script.
   This keeps the spec the single source of truth, so a later content fix here can't drift from
   the committed JSON. The script:
   - reads `docs/plans/t6-quiz-json-files-grodriguez34.md`;
   - extracts every fenced block that opens with a line of exactly ` ```json `;
   - asserts there are exactly **two** such blocks, the File 1 block first and the File 2 block
     second (nothing else in this spec may use a ` ```json ` fence);
   - `json.loads` each block;
   - asserts the first block's `game.title == "Computer Hardware Fundamentals"` and the second's
     `== "Sports Challenge"`;
   - replaces the placeholder **in the parsed structure, not the text**. In each bundle it
     collects the questions with `type == "click_region"` and asserts there is exactly one. It
     asserts that question's `answer_data["target"] == target`, the step 3 value computed from
     `TX, TY` (compared as a dict: `{"x": ..., "y": ...}`, both floats). It
     asserts that question's `config["image"]["data"]` equals the expected placeholder
     (`"<BASE64:motherboard>"` for File 1, `"<BASE64:halfcourt>"` for File 2), then assigns the
     base64 string there. It then asserts `json.dumps(bundle)` no longer contains `"<BASE64:"`;
   - writes each file with `json.dumps(bundle, indent=2, ensure_ascii=False)` plus a trailing
     newline.

Coordinates below are pixels. Rectangles are `(x0, y0, x1, y1)`.

Shared colors:

| Name | RGB |
|---|---|
| `BG` | (15, 23, 42) |
| `LINE_WHITE` | (255, 255, 255) |

**motherboard.png.** No text anywhere. Target feature: the CPU socket, center `TX, TY = 300, 190`,
giving target (0.5, 0.3167). All shapes are filled (`draw.rectangle(..., fill=...)`, no outline)
unless noted.

**Draw the rows in table order, top to bottom.** Inside a row, draw the base shape first and then
its details, in the order the Geometry column lists them. Each row draws only on top of earlier
rows, so every detail stays visible. In particular:
- row 4 (pin field) goes on top of row 3 (socket frame), leaving a 12 px frame border;
- row 5 (pins) goes on top of row 4, not underneath it;
- the RAM notches and clips go on top of their slots;
- the power-header holes go on top of the header;
- the chipset fins go on top of the heatsink.

No two rows overlap except these deliberate stackings (3→4→5, and each row's own details).

| # | Element | Geometry | Color |
|---|---|---|---|
| 1 | PCB | rect (20, 20, 580, 580) | `PCB` (31, 111, 63) |
| 2 | I/O block | rect (40, 40, 150, 260); then 4 port cutouts (55, 55+50k, 135, 85+50k), k=0..3 | (70, 70, 78); cutouts (30, 30, 35) |
| 3 | CPU socket frame | rect (240, 130, 360, 250), a 120 px square centered on (300, 190) | `SOCKET_FRAME` (200, 200, 205) |
| 4 | CPU socket pin field | rect (252, 142, 348, 238) | `SOCKET_FIELD` (225, 225, 230) |
| 5 | CPU socket pins | **3×3 px** dots, each `rectangle((256+8i, 146+8j, 258+8i, 148+8j))` (Pillow rectangle corners are inclusive), for **i, j ∈ 0..11 inclusive**: a 12×12 grid of 144 dots, the first covering (256..258, 146..148), the last (344..346, 234..236), all inside the pin field | `SOCKET_PIN` (150, 150, 155) |
| 6 | Retention lever | line (368, 140)→(368, 250), width 4, then line (352, 250)→(368, 250), width 4 | `SOCKET_FRAME` |
| 7 | RAM slots ×4 | for each x ∈ {420, 445, 470, 495}: slot rect (x, 90, x+14, 330); then notch rect (x, 200, x+14, 206) in `PCB`; then end clips (x, 90, x+14, 98) and (x, 322, x+14, 330) | slot (20, 20, 20); clips (240, 240, 240) |
| 8 | 24-pin power header | rect (545, 110, 570, 300); then holes 4×4 px, each `rectangle((549+10i, 114+10j, 552+10i, 117+10j))`, i∈{0,1}, j∈0..18 | (230, 230, 230); holes (40, 40, 40) |
| 9 | PCIe slots | rects (60, 400, 420, 414), (60, 450, 300, 464), (60, 500, 300, 514) | (20, 20, 20) |
| 10 | Chipset heatsink | rect (470, 440, 530, 500), a 60 px square; then fins = horizontal lines every 8 px from y=446 to 494 (7 lines), x 470→530, width 2 | (120, 120, 128); fins (90, 90, 98) |
| 11 | SATA ports ×4 | rects (x, 530, x+18, 560) for x ∈ {440, 468, 496, 524} | (40, 70, 170) |

The retention lever (row 6) sits 8 px right of the frame's edge at x = 360 and overlaps nothing but
the PCB. Its bottom arm runs x 352→368, overlapping the frame's bottom-right corner (x 352–360,
y ≈ 248–252) in the frame's own color, so no detail is lost.

Why these geometry choices:
- The socket is the largest square on the board and the only one with a pin texture and a lever.
  The chipset is deliberately half its size, with fins.
- The nearest RAM slot edge (x=420) is 120 px = 0.2 from the target, beyond the 0.15 partial
  radius, so tapping a RAM slot is a miss.
- The socket's half-width is 60 px = 0.1, so the 0.1 full-credit radius is the socket's inscribed
  circle. It touches the edge midpoints and covers π/4 ≈ 79% of the socket's area. The socket's
  corners are 84.9 px = 0.1414 away, inside the 0.15 partial radius, so **every tap on the
  socket earns at least partial credit**. Only its four corner regions give "Close!". An earlier
  draft used 0.08 (48 px), which covered only about 50% of the socket. Half of all correct
  identifications would have shown "Close!", which is wrong for a "which component is this"
  question.
- Pins are 3×3 px, not 1×1. The image shows at roughly 350 px wide on a phone (about 0.58×), where
  a 1 px dot averages away into the grey field. A 3 px dot stays about 1.75 px, so the pin texture
  that distinguishes the socket from the chipset survives. The 8 px pitch leaves 5 px of field
  between dots.

**halfcourt.png.** No text. Scale is 11 px/ft, horizontal center x = 300, baseline at the top.
Target feature: the free-throw line center, `TX, TY = 300, 249`, giving target (0.5, 0.415).
All lines are `LINE_WHITE`, width 3 unless noted. **Draw the rows in table order, top to bottom.**
The free-throw line (the target feature) is last on purpose, so nothing drawn later can cover the
target pixel.

| # | Element | Geometry | Color |
|---|---|---|---|
| 1 | Floor | rect (25, 40, 575, 557): 50 ft wide × 47 ft deep | `FLOOR` (217, 160, 102) |
| 2 | Lane (paint) | filled rect (212, 40, 388, 249): 16 ft wide, baseline to 19 ft; then outlined | `LANE` (181, 70, 47); outline white |
| 3 | Free-throw circle | ellipse outline, bbox (234, 183, 366, 315): radius 66 = 6 ft around (300, 249) | white |
| 4 | Backboard | line (267, 84)→(333, 84), width 4: 6 ft wide, 4 ft from baseline | white |
| 5 | Hoop | ellipse outline, bbox (292, 90, 308, 106), radius 8 around (300, 98), width 3 | `HOOP` (255, 120, 0) |
| 6 | 3-pt corner lines | lines (58, 40)→(58, 196) and (542, 40)→(542, 196): 3 ft from the sidelines | white |
| 7 | 3-pt arc | `arc` bbox (39, −163, 561, 359): radius 261 = 23.75 ft around (300, 98); start 22°, end 158° (Pillow degrees, clockwise from 3 o'clock, so it sweeps through the bottom) | white |
| 8 | Court outline | rect outline (25, 40, 575, 557) | white |
| 9 | Center circle (half) | `arc` bbox (234, 491, 366, 623), start 180°, end 360° | white |
| 10 | Free-throw line | line (212, 249)→(388, 249) | white |

Why these geometry choices:
- The arc meets the corner lines at y ≈ 98 + √(261² − 242²) ≈ 196, hence the 22°/158° angles.
- `fullCreditRadius` is **0.08** = 48 px, about 28 screen px at a phone width of roughly 350 px
  (0.58×). That is wider than a fingertip, so a deliberate tap on the middle of the line reads as
  "Correct!". The first draft's 0.05 (30 px, about 17 screen px) was narrower than a fingertip, so
  many correct taps would have shown "Close!". That is the same failure the motherboard's 0.08 → 0.1
  change fixed. Full credit covers the middle 96 px of the 176 px line (55%).
- The free-throw line's half-length is 88 px = 0.1467, inside the 0.15 partial radius, so any
  tap on the line earns at least partial credit. A tap on the outer 40 px at each end
  (48–88 px from center) shows "Close!".
- The hoop is 151 px = 0.2517 from the target, so it's a miss. This question is deliberately
  easy (party tone): the whole line scores, and the middle half is full credit.

### Validation

**Step 1: offline checks, split across two interpreters.** Neither Python can do all the checks
on its own, as verified on this machine:
- `.venv` has pydantic and the app's schemas, but **no Pillow** (`No module named 'PIL'`).
- The local `python3` has Pillow 12.3.0 but **no pydantic**.

So step 1 is two scratchpad scripts. Both read the committed files in `sample_games/`, not the
generator's in-memory data. Do not install Pillow into `.venv` just for this; that changes a shared
environment for a throwaway check.

**Step 1a (`validate_schema.py`, `.venv`).** Run it from `backend/` with `PYTHONPATH` set:

```bash
cd backend && PYTHONPATH=. ../.venv/bin/python <scratchpad>/validate_schema.py
```

`PYTHONPATH=.` is required. When Python runs a script *file*, it puts the script's own directory
(the scratchpad) at the front of `sys.path`, not the current directory. Without it,
`from app.schemas.admin import QuestionCreate, GameCreate` fails with `No module named 'app'`
(verified). An earlier "import confirmed" check had used `python -c`, which does put the current
directory on the path. The script reads `../sample_games/<file>`. It covers items 1–4 and 6
below; item 5 is step 1b.

**Step 1b (`validate_images.py`, local `python3`).** Run it from the repository root:
`python3 <scratchpad>/validate_images.py`. It covers item 5 below, plus item 6's
reporting for its own checks.

Both scripts must exit 0. For each of the two files, the checks are:
1. `bundle["format"] == "buzzer/game"`, `bundle["version"] == 1`, and `GameCreate(**bundle["game"])`
   succeeds.
2. For every question:
   - `QuestionCreate.model_validate(q, context={"import": True})` succeeds (the import path);
   - `QuestionCreate.model_validate(q)` succeeds with **no context** (the strict path, which
     proves no legacy `imageUrl` reliance);
   - `set(q) ⊆ {type, grading_type, prompt, config, answer_data, time_limit_seconds, points_value}`;
   - no `config.options` item is a plain string;
   - `prompt` contains none of `&`, `<`, `>` (see "Prompt sanitizing on import").
3. Coverage: exactly 12 questions; the `type` set equals all six types; 10 `ACCURACY` and 2
   `COMPLETENESS`.
4. `points_value` follows the table in "`points_value` rule". Every `COMPLETENESS` question has
   `answer_data == {}`. Answer-position checks, from "Content rules", all on `ACCURACY` questions:
   - the multiple-choice correct indices within a file are not all equal;
   - no multi-select's positive `answer_points` form a contiguous block at the start or end of the
     list;
   - the two files' multi-select `answer_points` lists differ;
   - each file's true/false questions include one keyed `true` and one keyed `false`;
   - the clock-speed fill-in-the-blank (hardware Q9) has `editDistance == 0`.
5. *(Step 1b.)* Each `click_region` image:
   - base64-decodes with `validate=True`;
   - starts with `b"\x89PNG\r\n\x1a\n"`;
   - opens in Pillow as `(600, 600)`;
   - is ≤ 30 KB decoded. If it's over, **validation fails, and that is the end of the run.** The
     generator never falls back to a different geometry: no smaller pins, no palette mode, no
     lower resolution. The committed image must match the tables in "Images" exactly. To fix an
     oversize image, revise this spec first (the geometry table, its rationale, and anything
     derived from it), then regenerate.
   - Pixel color checks: the pixel at `(round(x·600), round(y·600))` is:
     - motherboard: ∈ {`SOCKET_FRAME`, `SOCKET_FIELD`, `SOCKET_PIN`};
     - half-court: == `LINE_WHITE`.
   - The pixel at `(300, 98)` on the half-court is not `LINE_WHITE`. This confirms the target
     check isn't passing only because everything is white.
6. Each script prints one PASS/FAIL line per question it checks, in the form
   `file Q<n> <type> <grading>`, and exits non-zero on any failure.

**Step 2: live import and round-trip.**
1. `docker compose up -d`. The backend was not running when this spec was written; MySQL and
   Redis were.

   **Preflight: the database's migration state must match the checked-out branch.** Run
   `docker compose exec -T backend alembic heads` and `docker compose exec -T backend alembic
   current`. The backend container mounts `./backend`, so both read this branch's
   `backend/app/migrations/versions/`. Continue only if `current` prints exactly the revision
   `heads` prints, marked `(head)`. On `feature/t6` that is `004`.

   Stop if `current` names another revision, or fails with `Can't locate revision identified by
   '<rev>'`. Either means the shared local MySQL was migrated by another branch. This happened
   during implementation: `feature/t4-frontend`'s `005`/`006` had made `games.course_id` `NOT
   NULL`, so every import returned 500. The schema no longer matches this branch's models, so an
   import on it proves nothing about the files.

   **Do not downgrade or reset the shared `buzzer` database.** Other branches' work lives there.
   Validate against an isolated database instead:
   - Create it as MySQL root: `CREATE DATABASE buzzer_t6; GRANT ALL PRIVILEGES ON buzzer_t6.* TO
     'app_user'@'%';`
   - Put the compose override in the session scratchpad, not the repo. Name it anything **except**
     `docker-compose.override.yml`, because Compose loads that name automatically and it isn't
     gitignored. It sets only `services.backend.environment.DATABASE_URL` to the `.env` URL with
     the database name `buzzer_t6`, using `${MYSQL_PASSWORD}` interpolation so the password is
     never written to a file.
   - Recreate the backend with it:
     `docker compose -f docker-compose.yml -f <scratchpad>/<override>.yml up -d backend`.
   - Run `docker compose exec -T backend alembic upgrade head`. The backend doesn't migrate on its
     own; its startup only waits for the schema. `bootstrap_admin` then creates the `.env` admin in
     the new database within about 5 s.
   - Re-run the preflight. It must now pass, and `GET /api/health` must report `mysql: connected`.

   Step 3 uses this same isolated backend. Redis stays shared, which is harmless: room codes are
   random and checked for collisions.

   **Afterwards:** go back to the shared database with a plain `docker compose up -d backend`,
   without the override. Dropping `buzzer_t6` is the owner's call, since the imported games and
   test sessions live only there.
2. Log in as admin to get `$TOKEN` (README "Import a course roster" shows the call).
3. **Remove earlier copies first.** Import does not deduplicate, so re-running this step would
   leave duplicate games. `GET /api/admin/games` and, for every game whose `title` is exactly
   `"Computer Hardware Fundamentals"` or `"Sports Challenge"`, `DELETE /api/admin/games/{id}`
   (expect 204). This matches only these two exact titles, and it must: `delete_game` also
   deletes that game's sessions and scores, so never delete by anything looser than an exact
   title match. On a first run the list has no matches, and nothing is deleted.
4. `POST /api/admin/games/import` each file (`-F "file=@sample_games/<file>"`). Expect 201. Record
   each new game's `id`.
5. `GET /api/admin/games/{id}/export` for each new game.
6. Compare with parsed JSON, not text. What `export_game` (`backend/app/routers/admin.py`) emits,
   verified in source:
   - top level: exactly `format`, `version`, `game`, `questions`;
   - `game`: exactly `title`, `description`, `max_players`;
   - each question: exactly `type, grading_type, prompt, prompt_image, config, answer_data,
     time_limit_seconds, points_value`, ordered by `order_index`. Export has **no** `id` and
     **no** `order_index`.

   Compare as follows:
   - the top-level envelope and `game` must equal the source file's;
   - `len(exported["questions"]) == 12`, compared index by index, which also checks order;
   - for each question, `set(exported_q) == set(source_q) | {"prompt_image"}` and
     `exported_q["prompt_image"] is None`;
   - after dropping `prompt_image`, every remaining key must equal the source's. Compare numbers
     as floats, since MySQL JSON and `points_value` may turn `1` into `1.0`. Everything else is
     an exact match, including each `prompt` (which only holds if the no-`&<>` rule held) and each
     `config.image.data` string.

   Any extra or missing key is a failure, not something to filter out. It means export changed
   and this spec needs revisiting.
7. **Leave the two imported games in place.** T6 asks for the files to be imported into the
   running application. When step 2 ends, exactly one copy of each game exists, and step 3 uses
   them.

**Step 3: manual, on a real phone.**

Setup:
- **Host:** sign in to the Host app with the local admin account (the same credentials as step 2).
  An ADMIN passes `assert_host_can_use_course` / `assert_host_can_use_game` for any course and
  game, so no access grants are needed.
- **Course:** a room needs `{game_id, course_id}`. If the Host home page's course list is empty,
  create a course in the Admin app (Courses) first. Any course works; call it e.g. "T6 test". Do
  not import a roster: a roster isn't needed, because the phone joins as a guest.
- **Player:** on the phone, open the join URL or QR code and join as a **guest** (display name +
  email). `authorise_player` always admits GUEST users.
- Run **one room per game**, and **play every question of both games in order**, not just the
  ones listed below. The full run also exercises the 5- and 6-option layouts (see "Player input
  facts") and every prompt's display.

"A tap" below means: tap the image to place the marker, then press Submit. The first tap only
places the marker; tapping again moves it. Since each question is answered once per room, a
check that needs several different answers to the same question (Correct / Close / Incorrect)
needs either several phone players in the room or several runs of the game. Either is fine.

For each `click_region` question:
- the image renders on the phone, and "No image configured" does not appear;
- a tap on the target shows "Correct!";
- a tap between the full-credit and partial-credit radii shows "Close!". The probes below sit well
  inside that band, at least 10 px from either boundary, so an imprecise finger doesn't flip the
  result. Distances are to the target as it's stored, (0.5, 0.3167) and (0.5, 0.415):
  - **motherboard (250, 140) px** = (0.4167, 0.2333) normalized. It's on the socket frame, inside
    its top-left corner: dx = 0.0833, dy = 0.0834, distance **0.1179** (70.7 px). That's between
    0.1 full (60 px) and 0.15 partial (90 px), with 10.7 px and 19.3 px of margin.
  - **half-court (230, 249) px** = (0.3833, 0.415) normalized. It's on the free-throw line, 70 px
    left of center: distance **0.1167** (70 px). That's between 0.08 full (48 px) and 0.15 partial
    (90 px), with 22 px and 20 px of margin.
- a second half-court tap at **(255, 249) px** = (0.425, 0.415) shows "Correct!". It's 45 px from
  center (distance **0.075**), just inside the new 0.08 full radius. This confirms the widening
  from 0.05 took effect, since under 0.05 it would have shown "Close!". (Goldfish suggested this
  point as a "Close!" probe for the old 0.05 radius. Under 0.08 it's a full-credit probe, and
  (230, 249) takes over the "Close!" check.)
- a tap on a RAM slot / the hoop shows "Incorrect";
- the host results heatmap renders over the image.

For each `COMPLETENESS` question (File 1: Q11 `multi_select`, Q12 `numeric_estimate`; File 2: Q11
`multiple_choice`, Q12 `numeric_estimate`); see "`COMPLETENESS` questions … are safe" above:
- the phone shows "Answer recorded!";
- the **host results screen** renders:
  - MC/MS show per-option bars with none marked correct;
  - `numeric_estimate` shows a histogram with no green bucket and no "Correct value" line;
  - nothing is blank, and the page doesn't crash.

After each game's last question (both games end on a `COMPLETENESS` `numeric_estimate`, so this
covers the path right after one), check:
- **both game-over screens** render fully:
  - the host's recap card for every question, with the `COMPLETENESS` cards tagged
    "Participation" and the `numeric_estimate` ones showing only "average guess";
  - the phone's recap row for every question, with the `COMPLETENESS` rows showing "●" and no
    "correct answer" line;
- neither screen shows an error or ends up empty.

Also check that:
- the motherboard socket is recognizable at phone size;
- `26.2` can be typed and scores full credit.

### Commit

Two commits on `feature/t6`, in this order:

1. **Design commit, before any implementation.** Commit this finalized spec, plus any
   context-documentation (`CLAUDE.md`) changes made during design, as a `docs:` commit. The
   generator parses the committed spec, so the spec has to be final and committed before the
   generator runs. That way the JSON is derived from a recorded version.
2. **Implementation.** Write the generator and validation scripts in the scratchpad. Generate the
   two files, then run Validation steps 1–3.
3. **Implementation commit.** Commit only the two finished `sample_games/` JSON files, with the
   message `feat: add T6 sample quiz JSON files for grodriguez34`. Do not commit the scratchpad
   scripts or standalone PNGs.

If implementation finds a problem that needs a spec change (e.g. an oversize image, or the socket
unrecognizable on the phone), revise the spec and commit it as its own `docs:` commit. Then
regenerate. Never hand-edit the generated JSON so that it drifts from the spec.

The implementation commit needs no CLAUDE.md sync: `sample_games/` has no context file, and no
source code changes.

### Out of scope

The legacy `config.imageUrl` `click_region` questions in `sample_games/world_trivia_mixed.json`
and `sample_games/yli2544_party_music_and_movies.json` import but cannot be played (see Problem).
Fixing them is a separate task, and one file belongs to teammate yli2544. This spec only
records the problem.

### Known risks

- **Recognizability at phone size.** The unlabeled motherboard hasn't been seen on a phone yet.
  The pins are already 3×3 px for this reason. Step 3 is the gate. If it still fails, revise
  this spec first (see Commit), then regenerate:
  - enlarge the socket and its pins in the motherboard table;
  - update `answer_data` radii and the Step 3 probes to match;
  - keep `fullCreditRadius` equal to the socket's half-width, as a fraction of the image.

  The generator asserts its computed target against the spec's JSON, so a geometry change that
  moves the target also needs the JSON updated.
- **Pixel assertions depend on draw order.** The half-court table is in draw order, with the
  free-throw line last. Reordering it can leave the target pixel non-white, and step 1b would
  then fail.
- **Clock-speed unit: exact list, no edit distance (revised after mean-review).** The first version
  used `editDistance: 1`. Because edit distance applies to every accepted answer, the two-letter
  `"hz"` also admitted any one-letter answer: `"h"` and `"z"` both scored "Correct!", along with
  nonsense such as `"Hx"`. The question now uses **`editDistance: 0`**, and every answer we want is
  listed. The scorer lowercases, trims, and collapses inner whitespace runs to one space
  (`calculate_score`, `backend/app/services/game_service.py`), so case and extra spaces never
  matter, but anything else must be an exact entry:
  - **SI unit and its common prefixes:**
    - spelled out: `hertz`, `kilohertz`, `megahertz`, `gigahertz`;
    - abbreviated: `Hz`, `kHz`, `MHz`, `GHz`.

    `kHz` is kept on purpose: the 4004 in Q8 ran at 740 kHz, so it is a real CPU clock unit.
  - **The one typo that is still clearly the right word:** the dropped "t", `herz`, `megaherz`,
    `gigaherz`.
  - **A phone keyboard splitting the prefix:** `mega hertz`, `giga hertz`. These two are the
    prefixes CPU speeds are actually quoted in.
  - **The definition:** `cycles per second`.

  Rejected on purpose:
  - single letters and other 1-edit noise (`h`, `z`, `Hx`);
  - other typos (`hurtz`, `hertzs`);
  - punctuation (`GHz.`);
  - `kilo hertz` with a space.

  A near-miss scores 0 ("Incorrect"). That's acceptable for a 1-point classroom question, and the
  reveal shows the accepted list. The list is 14 entries long, so it takes a few lines on the
  results screen.
- **Strict GPU expansion (deliberate).** `"Graphics Processor Unit"` is 3 edits from
  `"Graphics Processing Unit"`, past `editDistance: 2`, so it is **rejected on purpose**. The
  question asks what the acronym stands for, and "Processing" is the answer being taught. Near
  typos still pass: `"Graphic Processing Unit"` and `"Graphics Processing Units"` are 1 edit, and
  `"Graphical Processing Unit"` is 2.
- **Near-misses on the Intel year.** `fullCreditTolerance: 0` means only exactly 1971 is
  "Correct!". 1968–1974 earns half credit.
