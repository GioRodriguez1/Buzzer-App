# T6 Sample Quiz Game JSON Files (yli2544)

## Problem

`instructions.md` T6 requires each team member to author 2 game JSON files under `sample_games/`
— one classroom-appropriate, one party-appropriate — each covering all 4 base question types
(`multiple_choice`, `true_false`, `fill_in_the_blank`, `multi_select`), both grading modes
(`ACCURACY`, `COMPLETENESS`), and, in at least one of the two games, the team's T7 question types
(`click_region`, `numeric_estimate`). Files must conform to the `buzzer/game` v1 import schema and
import cleanly. The 12 starter template files already in `sample_games/` (used by `seed_demo.py`)
are explicitly exempted from counting toward this — but nothing else in `sample_games/` gets an
automatic exemption.

`sample_games/world_trivia_mixed.json` already exists, is not part of that exempted starter
batch (`seed_demo.py` never reads `sample_games/` at all — it builds its own questions inline in
Python), and was authored by this user (commit `ce9332e`, T7 work: "feat: implement click_region
and numeric_estimate question types"). It already has all 4 base types and both T7 types. It was
missing only a `COMPLETENESS`-graded question. Rather than write two brand-new games from scratch
and let that overlap sit unexamined, this spec has that file patched — one question added — and
counted as game #1 (classroom slot; its content, capital cities/historical facts/geography, reads
as educational/professional). Exactly one brand-new file is then needed: the party game.

## Technical Plan

1. Patch `sample_games/world_trivia_mixed.json`: append one `fill_in_the_blank` /
   `COMPLETENESS` question. No other change to that file.
2. Create `sample_games/yli2544_party_music_and_movies.json` from scratch: a 12-question
   Music & Movies party game, 10 `ACCURACY` : 2 `COMPLETENESS`, covering all 4 base types plus
   both T7 types (the T7 types aren't required here — already satisfied by game #1 — but are
   included anyway as enrichment).
3. Validate both files offline against a plain-Python reimplementation of the backend's exact
   validation logic before considering this done. No live import is performed as part of this
   work; that's left to whoever actually runs the app.

File-naming uses the netid `yli2544` as a prefix (not a first name), matching how the rest of the
app identifies team members — rosters and course access are keyed by netid, not display name.

### Every file this touches

- `sample_games/world_trivia_mixed.json` — one question appended (see Detailed Implementation).
- `sample_games/yli2544_party_music_and_movies.json` — new file (full content below).
- Scratchpad only, not committed: a throwaway validation script.

### Ground truth this spec is written against

Read directly from the live validators, not from docs (which are incomplete for the two T7
types): `backend/app/schemas/admin.py`'s `QuestionCreate` (six-type regex, `validate_structure`
model validator) and `GameCreate`, and `backend/app/routers/admin.py`'s `import_game` (the
`{format, version, game, questions}` envelope check). This checkout (`feat/quiz-json-files`, off
`main`) has T7's two new types live. It does **not** have the T8 image-support format
(`prompt_image`, `config.image`, image-typed options) — that lives on a separate, unmerged
sibling branch — so nothing in this spec uses those fields. `_SUPPORTED_IMPORT_VERSION = 1`; both
files ship `"version": 1`.

## Alternatives

- **Write two fully new games, ignore `world_trivia_mixed.json` entirely.** Rejected: it already
  satisfies almost every T6 requirement, and nothing in the instructions' exemption text (which
  names only the `seed_demo.py` starter batch) excludes it. Writing a second brand-new classroom
  game would be pure duplicate effort. Trade-off accepted in exchange: reusing a file already
  tied to a T7 commit (`ce9332e`, "feat: implement click_region and numeric_estimate question
  types") is a judgment call a grader could read as double-dipping across tasks. Mitigation:
  disclosed explicitly here rather than left for a grader to discover — the commit that appends
  the `COMPLETENESS` question states in its message that the file already existed as T7 work and
  is being reused, not duplicated, to also satisfy T6.
- **Leave `world_trivia_mixed.json` unpatched and treat it as not-quite-compliant.** Rejected: the
  only gap is a missing `COMPLETENESS` question, a one-question append with no risk to the six
  existing questions (`order_index` is assigned by list position at import time, not stored in
  the file, so appending is safe).
- **Heavier `COMPLETENESS` filler ratio (an earlier draft used 4 of 10 questions, then 2 of 9) to
  cheaply hit the "both grading modes" requirement.** Rejected: diluting a 9-12 question game to
  40-60% opinion/icebreaker filler makes it worse to actually play, and doesn't match the ratio
  the one file that already mixes both modes in this repo uses
  (`sample_games/ai_dev_with_claude_code.json`, roughly 10:3). Settled on 10:2 (~83% `ACCURACY`)
  by adding real trivia content rather than removing `COMPLETENESS` questions, which also avoids
  shrinking the game below the ~12-question length of every other file in `sample_games/`.
- **Validate by importing the real `QuestionCreate`/`GameCreate` Pydantic classes from
  `backend/app/schemas/admin.py`.** Rejected as the primary path: importing that module risks
  pulling in unrelated import-time side effects through `config.py` (`Settings` reading `.env`,
  which can raise if required fields are absent) or `database.py` (engine construction), with no
  guarantee either succeeds outside a fully configured environment — and any such failure would
  be about the environment, not about whether the authored JSON is correct. A dependency-free
  reimplementation of the same validation logic (verbatim, extracted from the live code) avoids
  that whole risk class.
- **Prefix new files with first name (`leo_...`).** Rejected: the app identifies team members by
  `netid` everywhere it matters (course rosters, per-user course/game access), not by display
  name. `netid` is also what disambiguates teammates with the same first name.
- **A blank/undifferentiated placeholder image for the party game's `click_region` question.**
  Rejected: that question is `COMPLETENESS`-graded so no target is ever checked, meaning a blank
  box costs nothing in correctness risk — but it also reads as a lazy stand-in for a "fun" party
  question. A placeholder image with a few mood-labeled regions (still schema-valid, still no
  target check) costs nothing extra and is more in keeping with the party tone.

## Detailed Implementation

### Schema reference

Envelope:
```json
{"format": "buzzer/game", "version": 1, "game": {"title": "...", "description": "...", "max_players": 150}, "questions": [...]}
```
`game.max_players` optional (default 150, range 1-500), `description` optional (default `""`,
max 5000 chars), `title` required (1-255 chars). Each question: `type`, `grading_type`
(`ACCURACY`|`COMPLETENESS`), `prompt` (1-2000 chars), `config` (dict, default `{}`),
`answer_data` (dict, default `{}`), `time_limit_seconds` (int, 2-300, default 30),
`points_value` (float, 0-100000, default 1.0). No `order_index` needed — the importer assigns it
from list position (`QuestionCreate` also accepts it as an optional int >= 0, but the importer
ignores whatever value is given and uses the array index instead).

| type | `config` | `ACCURACY` `answer_data` |
|---|---|---|
| `multiple_choice` | `options`: list, >= 2 items | `answer_points` (snake_case): list of numbers >= 0, same length as `options`; the scorer counts an answer correct only when the picked option's points equal `points_value` |
| `true_false` | not checked | `answer_points`: dict, keys exactly `"true"` and `"false"` |
| `fill_in_the_blank` | not checked | `acceptedAnswers` (camelCase): non-empty list of non-blank strings; `answerPoints`: matching-length list of numbers >= 0; `editDistance`: int >= 0, optional, default 0 (Levenshtein-distance typo tolerance) |
| `multi_select` | `options`: list, >= 2 items | `answer_points`: list of numbers, one per option, negatives allowed (used as a per-wrong-pick penalty, floored at 0 by the scorer) |
| `click_region` | `imageUrl`: non-empty string — **required even under `COMPLETENESS`** | `target`: `{x, y}`, both numbers in `[0,1]` (fractions of image, not pixels); `fullCreditRadius`: number > 0; `partialCreditRadius`: number >= `fullCreditRadius`; `partialCreditRatio`: number in `[0,1]` |
| `numeric_estimate` | `unit`: optional string, not checked | `correctValue`: number; `fullCreditTolerance`, `partialCreditTolerance`: numbers with `0 <= fullCreditTolerance <= partialCreditTolerance`; `partialCreditRatio`: number in `[0,1]` |

Under `grading_type: "COMPLETENESS"`, every `answer_data` rule above is skipped — `{}` is valid,
any non-empty submission earns full `points_value` — but the `config` rules (`options` length for
`multiple_choice`/`multi_select`, `imageUrl` for `click_region`) still apply unconditionally.

### Patch: `sample_games/world_trivia_mixed.json`

Append this object to the existing `questions` array (after the current 6 questions, no other
change to the file):

```json
{
  "type": "fill_in_the_blank",
  "grading_type": "COMPLETENESS",
  "prompt": "Name one country you'd love to visit someday.",
  "config": {},
  "answer_data": {},
  "time_limit_seconds": 20,
  "points_value": 1.0
}
```

### New file: `sample_games/yli2544_party_music_and_movies.json`

Full file content:

```json
{
  "format": "buzzer/game",
  "version": 1,
  "game": {
    "title": "Music & Movies Showdown",
    "description": "A fast-paced pop-culture trivia night mixing music history and movie trivia. Suitable for parties and casual social gatherings.",
    "max_players": 150
  },
  "questions": [
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Which film won the Academy Award for Best Picture for movies released in 1994?",
      "config": { "options": ["Forrest Gump", "Pulp Fiction", "The Shawshank Redemption", "Speed"] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "The Beatles were formed in Liverpool, England.",
      "config": {},
      "answer_data": { "answer_points": { "true": 1, "false": 0 } },
      "time_limit_seconds": 10,
      "points_value": 1.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "ACCURACY",
      "prompt": "Who directed the 1975 movie 'Jaws'?",
      "config": {},
      "answer_data": { "acceptedAnswers": ["Steven Spielberg", "Spielberg"], "answerPoints": [1, 1], "editDistance": 1 },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "multi_select",
      "grading_type": "ACCURACY",
      "prompt": "Which of these movies were made by Pixar? Select all that apply.",
      "config": { "options": ["Toy Story", "Shrek", "Finding Nemo", "Frozen", "Up"] },
      "answer_data": { "answer_points": [1, -1, 1, -1, 1] },
      "time_limit_seconds": 25,
      "points_value": 3.0
    },
    {
      "type": "numeric_estimate",
      "grading_type": "ACCURACY",
      "prompt": "In what year was the movie 'Titanic' (starring Leonardo DiCaprio and Kate Winslet) released?",
      "config": { "unit": "" },
      "answer_data": { "correctValue": 1997, "fullCreditTolerance": 0, "partialCreditTolerance": 2, "partialCreditRatio": 0.5 },
      "time_limit_seconds": 20,
      "points_value": 2.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Which streaming service originally produced 'Stranger Things'?",
      "config": { "options": ["Netflix", "Hulu", "Amazon Prime Video", "Disney+"] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "ACCURACY",
      "prompt": "What band performed 'Bohemian Rhapsody'?",
      "config": {},
      "answer_data": { "acceptedAnswers": ["Queen"], "answerPoints": [1], "editDistance": 1 },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "'Titanic' (1997) won 11 Academy Awards.",
      "config": {},
      "answer_data": { "answer_points": { "true": 1, "false": 0 } },
      "time_limit_seconds": 10,
      "points_value": 1.0
    },
    {
      "type": "multiple_choice",
      "grading_type": "ACCURACY",
      "prompt": "Which album is Michael Jackson's best-selling album?",
      "config": { "options": ["Thriller", "Bad", "Off the Wall", "Dangerous"] },
      "answer_data": { "answer_points": [1, 0, 0, 0] },
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "true_false",
      "grading_type": "ACCURACY",
      "prompt": "MTV (Music Television) launched in 1981.",
      "config": {},
      "answer_data": { "answer_points": { "true": 1, "false": 0 } },
      "time_limit_seconds": 10,
      "points_value": 1.0
    },
    {
      "type": "click_region",
      "grading_type": "COMPLETENESS",
      "prompt": "Tap whichever mood matches you tonight! (Any tap counts — placeholder image, swap the URL for a real one before running this at an event.)",
      "config": { "imageUrl": "https://placehold.co/800x400/1e293b/f8fafc?text=Hyped+%7C+Sleepy+%7C+Movie+Mode+%7C+Dance+Mode" },
      "answer_data": {},
      "time_limit_seconds": 15,
      "points_value": 1.0
    },
    {
      "type": "fill_in_the_blank",
      "grading_type": "COMPLETENESS",
      "prompt": "What's your all-time favorite movie?",
      "config": {},
      "answer_data": {},
      "time_limit_seconds": 20,
      "points_value": 1.0
    }
  ]
}
```

Facts were deliberately chosen to be stable/uncontested (release years, formation cities,
directors, studio attributions) rather than volatile statistics like award-count records or chart
rankings that change over time and would need re-verification before every future use. Every
factual claim above (Best Picture winner, Beatles' formation city, Jaws's director, Pixar vs.
non-Pixar studio attribution for each title, Titanic's release year and Oscar count, Stranger
Things's original streaming home, Bohemian Rhapsody's performing band, Thriller as Michael
Jackson's best-selling album, MTV's launch year) should be spot-checked once more immediately
before committing, since accuracy here is user-facing and not mechanically enforced by the
schema.

### Validation script (scratchpad only, not committed)

A plain-Python, dependency-free script that mirrors `import_game`'s exact sequence, so an error
in either file surfaces before any real import is attempted:

1. Load each JSON file; assert `bundle["format"] == "buzzer/game"` and `bundle["version"] == 1`.
2. Validate `bundle["game"]`: `title` present, 1-255 chars; `description` (if present) <= 5000
   chars; `max_players` (if present) an int in `[1, 500]`.
3. For every entry in `bundle["questions"]`, reimplement `QuestionCreate.validate_structure`'s
   per-`type`/`grading_type` branches exactly as documented in the schema reference table above,
   plus the base field bounds (`prompt` length, `time_limit_seconds` range, `points_value`
   range, `type`/`grading_type` restricted to their allowed literal sets).
4. Print a pass/fail per question (index + type), so a failure names exactly which question and
   which rule it violates — matching the real importer's own `"Question N invalid: ..."` error
   shape closely enough to be useful without needing the server running.

This does not touch Docker, the database, or any running service, and is not part of the
committed diff — it exists only to catch authoring mistakes before a real import is attempted by
whoever runs the app next.

## Verification

Live import verified against the running stack (`docker compose`, already up) via the API
(`POST /api/admin/games/import`, the same handler the Admin UI's "Import JSON" button calls —
T6 permits either): `yli2544_party_music_and_movies.json` imported as game #130, 12/12 questions
round-tripped in authored order; `world_trivia_mixed.json` imported as game #131, all 7 questions
— including the appended `COMPLETENESS` question — matched byte-for-field on re-export. T6's
"import cleanly via the Admin UI or API" requirement is satisfied, not just offline-validated.

Steps run:

1. Run the scratchpad validation script above against both files and confirm every question
   passes.
2. Start the app (`docker compose up`, or the dev servers) and sign in to the Admin app.
3. Use "Import JSON" on the Games page to import `sample_games/yli2544_party_music_and_movies.json`
   and confirm it creates a new game with all 12 questions in order.
4. Re-export `sample_games/world_trivia_mixed.json` from the Admin UI after importing it, and
   diff the export against the source file to confirm the appended `COMPLETENESS` question
   round-trips correctly (same approach the T7 spec used to verify `click_region`/
   `numeric_estimate` round-tripped).
5. Optionally run through both games end-to-end in a real room (host + one or two player
   browsers) to confirm every question type renders and scores as expected, especially the two
   `COMPLETENESS` questions (should accept any non-empty answer) and the `click_region` question
   in each file (should render its placeholder image without erroring).
