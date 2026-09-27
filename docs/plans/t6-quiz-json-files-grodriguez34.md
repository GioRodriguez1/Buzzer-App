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
        { "type": "text", "value": "CPU" },
        { "type": "text", "value": "RAM" },
        { "type": "text", "value": "Power supply (PSU)" },
        { "type": "text", "value": "Hard disk drive" }
      ] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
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
        { "type": "text", "value": "CPU registers" },
        { "type": "text", "value": "L2 cache" },
        { "type": "text", "value": "Main memory (DRAM)" },
        { "type": "text", "value": "NVMe SSD" }
      ] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multi_select",
      "grading_type": "ACCURACY",
      "prompt": "Which of these are non-volatile storage (they keep their data without power)? Select all that apply.",
      "config": { "options": [
        { "type": "text", "value": "Solid-state drive (SSD)" },
        { "type": "text", "value": "Hard disk drive (HDD)" },
        { "type": "text", "value": "USB flash drive" },
        { "type": "text", "value": "DRAM main memory" },
        { "type": "text", "value": "CPU L1 cache" }
      ] },
      "answer_data": { "answer_points": [1, 1, 1, -1, -1] },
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
        "fullCreditRadius": 0.08,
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
      "answer_data": { "acceptedAnswers": ["hertz", "Hz", "gigahertz", "GHz", "megahertz", "MHz"], "answerPoints": [1, 1, 1, 1, 1, 1], "editDistance": 1 },
      "time_limit_seconds": 20,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Most modern NVMe SSDs plug into which motherboard slot?",
      "config": { "options": [
        { "type": "text", "value": "M.2" },
        { "type": "text", "value": "VGA" },
        { "type": "text", "value": "PS/2" },
        { "type": "text", "value": "IDE" }
      ] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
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
        { "type": "text", "value": "Volleyball" },
        { "type": "text", "value": "Tennis" },
        { "type": "text", "value": "Badminton" },
        { "type": "text", "value": "Basketball" },
        { "type": "text", "value": "Soccer" }
      ] },
      "answer_data": { "answer_points": [1, 1, 1, -1, -1] },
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
        "fullCreditRadius": 0.05,
        "partialCreditRadius": 0.15,
        "partialCreditRatio": 0.5
      },
      "time_limit_seconds": 20,
      "points_value": 2.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "Golf has been played on the Moon.",
      "config": {},
      "answer_data": { "answer_points": { "true": 1, "false": 0 } },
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
| Golf on the Moon | Alan Shepard, Apollo 14, Feb 1971 | NASA, Apollo 14 mission page |
| Stanley Cup | ice hockey (NHL) | NHL |
| Touchdown value | 6 points | NFL Rulebook, Rule 11 |

### Images

The generator is a Python script in the session scratchpad, not committed. It runs with the
**local** Python, which has Pillow 12.3.0; Pillow is not in `backend/requirements.txt`. It:
1. draws each image with `PIL.ImageDraw` on `Image.new("RGB", (600, 600), BG)`;
2. saves it as PNG with `optimize=True`, **RGB mode, not palette mode**;
3. computes `target = {"x": round(TX / 600, 4), "y": round(TY / 600, 4)}` from the same `TX, TY`
   constants used to draw the target feature, and asserts it equals the value in this spec;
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
   - replaces the one `"<BASE64:motherboard>"` / `"<BASE64:halfcourt>"` string in each (asserting
     it occurs exactly once);
   - writes each file with `json.dumps(bundle, indent=2, ensure_ascii=False)` plus a trailing
     newline.

Coordinates below are pixels. Rectangles are `(x0, y0, x1, y1)`.

Shared colors:

| Name | RGB |
|---|---|
| `BG` | (15, 23, 42) |
| `LINE_WHITE` | (255, 255, 255) |

**motherboard.png.** No text anywhere. Target feature: the CPU socket, center `TX, TY = 300, 190`,
giving target (0.5, 0.3167).

| Element | Geometry | Color |
|---|---|---|
| PCB | rect (20, 20, 580, 580) | `PCB` (31, 111, 63) |
| I/O block | rect (40, 40, 150, 260); 4 port cutouts (55, 55+50k, 135, 85+50k), k=0..3 | (70, 70, 78); cutouts (30, 30, 35) |
| CPU socket frame | rect (240, 130, 360, 250), a 120 px square centered on (300, 190) | `SOCKET_FRAME` (200, 200, 205) |
| CPU socket pin field | rect (252, 142, 348, 238) | `SOCKET_FIELD` (225, 225, 230) |
| CPU socket pins | 1×1 px dots at (256+8i, 146+8j) for **i, j ∈ 0..11 inclusive**: a 12×12 grid of 144 dots from (256, 146) to (344, 234) | `SOCKET_PIN` (150, 150, 155) |
| Retention lever | line (368, 140)→(368, 250), width 4, plus line (352, 250)→(368, 250), width 4 | `SOCKET_FRAME` |
| RAM slots ×4 | rects (x, 90, x+14, 330) for x ∈ {420, 445, 470, 495}; notch rect (x, 200, x+14, 206) in `PCB`; end clips (x, 90, x+14, 98) and (x, 322, x+14, 330) | slot (20, 20, 20); clips (240, 240, 240) |
| 24-pin power header | rect (545, 110, 570, 300); holes 4×4 px at (549+10i, 114+10j), i∈{0,1}, j∈0..18 | (230, 230, 230); holes (40, 40, 40) |
| PCIe slots | rects (60, 400, 420, 414), (60, 450, 300, 464), (60, 500, 300, 514) | (20, 20, 20) |
| Chipset heatsink | rect (470, 440, 530, 500), a 60 px square; fins = horizontal lines every 8 px from y=446 to 494, width 2 | (120, 120, 128); fins (90, 90, 98) |
| SATA ports ×4 | rects (x, 530, x+18, 560) for x ∈ {440, 468, 496, 524} | (40, 70, 170) |

Why these geometry choices:
- The socket is the largest square on the board and the only one with a pin texture and a lever.
  The chipset is deliberately half its size, with fins.
- The nearest RAM slot edge (x=420) is 120 px = 0.2 from the target, beyond the 0.15 partial
  radius, so tapping a RAM slot is a miss.
- The socket's half-width is 0.1. The 0.08 full-credit radius therefore lies inside the socket,
  and the 0.15 partial radius reaches just past its edge.

**halfcourt.png.** No text. Scale is 11 px/ft, horizontal center x = 300, baseline at the top.
Target feature: the free-throw line center, `TX, TY = 300, 249`, giving target (0.5, 0.415).
All lines are `LINE_WHITE`, width 3 unless noted.

| Element | Geometry | Color |
|---|---|---|
| Floor | rect (25, 40, 575, 557): 50 ft wide × 47 ft deep | `FLOOR` (217, 160, 102) |
| Lane (paint) | filled rect (212, 40, 388, 249): 16 ft wide, baseline to 19 ft; then outlined | `LANE` (181, 70, 47); outline white |
| Free-throw line | line (212, 249)→(388, 249). **Drawn after the lane fill and the FT circle.** | white |
| Free-throw circle | ellipse outline, bbox (234, 183, 366, 315): radius 66 = 6 ft around (300, 249) | white |
| Backboard | line (267, 84)→(333, 84), width 4: 6 ft wide, 4 ft from baseline | white |
| Hoop | ellipse outline, bbox (292, 90, 308, 106), radius 8 around (300, 98), width 3 | `HOOP` (255, 120, 0) |
| 3-pt corner lines | lines (58, 40)→(58, 196) and (542, 40)→(542, 196): 3 ft from the sidelines | white |
| 3-pt arc | `arc` bbox (39, −163, 561, 359): radius 261 = 23.75 ft around (300, 98); start 22°, end 158° (Pillow degrees, clockwise from 3 o'clock, so it sweeps through the bottom) | white |
| Court outline | rect outline (25, 40, 575, 557) | white |
| Center circle (half) | `arc` bbox (234, 491, 366, 623), start 180°, end 360° | white |

Why these geometry choices:
- The arc meets the corner lines at y ≈ 98 + √(261² − 242²) ≈ 196, hence the 22°/158° angles.
- The free-throw line's half-length is 88 px = 0.1467, inside the 0.15 partial radius, so any
  tap on the line earns at least partial credit.
- The hoop is 151 px = 0.2517 from the target, so it's a miss. This question is deliberately
  easy (party tone).

### Validation

**Step 1: offline, real validator.** Put the script in the scratchpad and run it from `backend/`
with `../.venv/bin/python`. For each of the two files it asserts:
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
   `answer_data == {}`.
5. Each `click_region` image:
   - base64-decodes with `validate=True`;
   - starts with `b"\x89PNG\r\n\x1a\n"`;
   - opens in Pillow as `(600, 600)`;
   - is ≤ 30 KB decoded. If it's over, reduce the pin-dot density; don't switch to palette mode.
   - Pixel color checks: the pixel at `(round(x·600), round(y·600))` is:
     - motherboard: ∈ {`SOCKET_FRAME`, `SOCKET_FIELD`, `SOCKET_PIN`};
     - half-court: == `LINE_WHITE`.
   - The pixel at `(300, 98)` on the half-court is not `LINE_WHITE`. This confirms the target
     check isn't passing only because everything is white.
6. Print one PASS/FAIL line per question, in the form `file Q<n> <type> <grading>`, and exit
   non-zero on any failure.

**Step 2: live import and round-trip.**
1. `docker compose up -d`. The backend was not running when this spec was written; MySQL and
   Redis were.
2. Log in as admin to get `$TOKEN` (README "Import a course roster" shows the call).
3. `POST /api/admin/games/import` each file (`-F "file=@sample_games/<file>"`). Expect 201.
4. `GET /api/admin/games/{id}/export` for each new game.
5. Compare with parsed JSON, not text. What `export_game` (`backend/app/routers/admin.py`) emits,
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

**Step 3: manual, on a real phone.** Create a room that uses each game, with one host and at
least one phone player. "A tap" below means: tap the image to place the marker, then press
Submit. The first tap only places the marker; tapping again moves it. For each `click_region`
question:
- the image renders on the phone, and "No image configured" does not appear;
- a tap on the target shows "Correct!";
- a tap just outside the full-credit radius shows "Close!", e.g.:
  - socket corner, about (0.40, 0.22);
  - end of the free-throw line;
- a tap on a RAM slot / the hoop shows "Incorrect";
- the host results heatmap renders over the image.

Also check that:
- the motherboard socket is recognizable at phone size;
- `26.2` can be typed and scores full credit;
- each `COMPLETENESS` `numeric_estimate` shows "Answer recorded!".

### Commit

Commit only the two JSON files on `feature/t6`, with the message
`feat: add T6 sample quiz JSON files for grodriguez34`. Do not commit the scratchpad scripts or
standalone PNGs.

No CLAUDE.md sync is needed: `sample_games/` has no context file, and no source code changes.

### Out of scope

The legacy `config.imageUrl` `click_region` questions in `sample_games/world_trivia_mixed.json`
and `sample_games/yli2544_party_music_and_movies.json` import but cannot be played (see Problem).
Fixing them is a separate task, and one file belongs to teammate yli2544. This spec only
records the problem.

### Known risks

- **Recognizability at phone size.** The unlabeled motherboard hasn't been seen on a phone yet.
  Step 3 is the gate; if it fails, enlarge the socket and its pins and move the radii with it
  (the target is re-derived automatically).
- **Pixel assertions depend on draw order.** The free-throw line must be drawn after the lane
  fill and the FT circle, or the target pixel may not be white.
- **Loose unit matching.** Accepted answers are hertz, gigahertz and megahertz, each spelled out
  and abbreviated. `megahertz`/`MHz` are listed explicitly rather than relying on edit distance:
  `"megahertz"` is 2 edits from `"gigahertz"`, so without its own entry it would be rejected
  while `"MHz"` got in by accident. With `editDistance: 1` and case-insensitive matching (checked
  with the scorer's own `rapidfuzz` Levenshtein):
  - `"kHz"` (1 from `hz`) is also accepted, which is fine because it's still a unit of frequency;
  - `"herz"` and `"gigaherz"` (1 each) are accepted as typos;
  - the nonsense `"Hx"` (1 from `hz`) is also accepted, an accepted looseness at this length.
- **Strict GPU expansion (deliberate).** `"Graphics Processor Unit"` is 3 edits from
  `"Graphics Processing Unit"`, past `editDistance: 2`, so it is **rejected on purpose**. The
  question asks what the acronym stands for, and "Processing" is the answer being taught. Near
  typos still pass: `"Graphic Processing Unit"` and `"Graphics Processing Units"` are 1 edit, and
  `"Graphical Processing Unit"` is 2.
- **Near-misses on the Intel year.** `fullCreditTolerance: 0` means only exactly 1971 is
  "Correct!". 1968–1974 earns half credit.
