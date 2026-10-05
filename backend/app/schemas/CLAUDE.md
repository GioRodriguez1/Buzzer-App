# schemas/

Pydantic v2 request/response models for the REST API, plus one internal scoring result. Validation
only — no behaviour. WebSocket payloads are not modelled here; `websocket/gateway.py` builds them
as plain dicts.

## Contents

- `admin.py` — models for `routers/admin.py`: courses (`CourseCreate/Update/Response`), roster
  (`RosterEntryResponse`, `RosterEntryPatch`, `RosterRowIn`, `RosterImportPayload`,
  `RosterUploadResult`), games (`GameCreate/Update/Response`), questions
  (`QuestionCreate/Update/Response/Reorder`), local users (`UserCreate/Update/Response`,
  `UserWithAccessResponse`), access grants (`CourseAccessGrant`, `GameAccessGrant`) and
  `AdminSessionItem`. Requests set `extra="forbid"`; responses use `from_attributes=True`, except
  `AdminSessionItem`, which is built from a hand-made dict.
- `auth.py` — `LoginRequest` (username + password, or dev-only `netid`), `TokenResponse` and
  `RefreshResponse` (identical shape), `TempTokenResponse`, `GuestJoinRequest`
  (`display_name` <= 50, `email`, `room_code` exactly 6 chars).
- `game.py` — host-facing: `RoomCreateRequest/Response`, `RoomInfoResponse`, `ActiveSessionItem`,
  `MyCourseItem`, `MyGameItem`. Also `ScoreResult` (`points_awarded`, `is_correct`; returned by
  `game_service.calculate_score`, not an API response) and `QuestionPublic` (a question without
  `answer_data` or `grading_type`).
- `__init__.py` — empty.

## How it fits in

Each router imports its matching file (`admin` -> `schemas/admin`, `auth` -> `schemas/auth`,
`game` -> `schemas/game`). `services/game_service` imports `ScoreResult`. Nothing here imports from
`models/`; ORM objects are converted through `from_attributes`.

### Question validation (`QuestionCreate`)

`QuestionCreate` checks a new question in two passes. Pydantic first validates each field on its own:
`type` must be `multiple_choice | true_false | fill_in_the_blank | multi_select | click_region |
numeric_estimate` (six types as of T7), `grading_type` `ACCURACY | COMPLETENESS`, `prompt` 1-2000
chars, `time_limit_seconds` 2-300 (default 30), `points_value` 0-100000 (default 1.0), `order_index`
>= 0 or omitted (the router then appends), and unknown fields are rejected. Then `validate_structure`
(`@model_validator(mode="after")`) runs, only once every field is valid, so it can compare fields
with each other: it reads `type` and `grading_type` together and checks that `config` and
`answer_data` have the shape that combination needs. It is a chain of `if`s that raises `ValueError`
on the first problem, so a client sees one structural error at a time.

What it requires (the `answer_data` rules apply only when `grading_type` is ACCURACY, except where
noted):

| type | `config` | `answer_data` (ACCURACY only, except where noted) |
|---|---|---|
| `multiple_choice` | `options`: a list of >= 2 items, each `{type: "text", value: <non-empty str>}` or `{type: "image", data: <base64>, contentType: <png\|jpeg\|gif\|webp>}` (T8; per-item shape checked unconditionally) | `answer_points`: list, one number >= 0 per option |
| `true_false` | nothing checked | `answer_points`: dict whose keys are exactly `"true"` and `"false"` |
| `fill_in_the_blank` | nothing checked | `acceptedAnswers`: non-empty list of non-blank strings; `answerPoints`: list of numbers >= 0, same length; `editDistance`: int >= 0, optional (default 0) |
| `multi_select` | `options`: same shape as `multiple_choice`, >= 2 items | `answer_points`: list, one number per option (negatives allowed) |
| `click_region` | `image`: `{data, contentType}` in the same embedded shape (T8; checked regardless of grading type) — or, only when `validate_structure` runs under import context, the legacy `imageUrl` string with no `image` (T6 v1 file compatibility) | `target`: `{x, y}`, both numbers in `[0, 1]`; `fullCreditRadius`: number > 0; `partialCreditRadius`: number >= `fullCreditRadius`; `partialCreditRatio`: number in `[0, 1]` |
| `numeric_estimate` | nothing checked | `correctValue`: number; `fullCreditTolerance`, `partialCreditTolerance`: numbers with `0 <= fullCreditTolerance <= partialCreditTolerance`; `partialCreditRatio`: number in `[0, 1]` |

`COMPLETENESS` questions skip the `answer_data` checks (any answer earns full points); the
`options` rule for multiple_choice and multi_select and the `image`/`imageUrl` rule for click_region
still apply (those are `config` checks, not `answer_data` checks, so they run unconditionally). The
top-level `prompt_image` field (T8, every question type, optional) is checked against the same
embedded-image shape whenever it's present.

**The embedded-image shape (T8), used identically for `prompt_image`, each `config.options[]` item
of type `"image"`, and `click_region`'s `config.image`:** `{data: <raw base64, never a "data:"
URI>, contentType: <one of image/png|jpeg|gif|webp>}`. `data`'s decoded byte length must be under
5 MB. Malformed base64 is a clean `ValueError` (422), not an uncaught decode exception.

**The `click_region` legacy-`imageUrl` exception only applies under import.** `import_game`
(`routers/admin.py`) calls `QuestionCreate.model_validate(q, context={"import": True})` instead of
plain `QuestionCreate(**q)`; `validate_structure` reads `info.context` and only then accepts
`imageUrl`-without-`image`. Every other caller (`POST .../questions`, `update_question`'s merge)
passes no context, so they stay strict — this is deliberate, not an oversight: loosening the check
unconditionally would also loosen it for the normal editor path. `import_game` also normalizes
legacy plain-string `options` (pre-T8 `sample_games/*.json`, T6) into the `{type: "text", value}`
shape itself, before validation — see `_normalize_legacy_options` in `routers/CLAUDE.md`.

Example from `scripts/seed_demo.py`: `config.options = [{"type": "text", "value": "Mars"}, ...,
{"type": "text", "value": "Neptune"}]` with `answer_points = [0, 0, 1, 0]` and `points_value = 1`
makes Saturn the only full-credit answer. `answer_points[i]` is the points earned by picking option
`i`; for multiple_choice the scorer counts an answer as correct only when its points equal
`points_value`.

Where it runs: `POST /admin/games/{id}/questions` (FastAPI builds `QuestionCreate` from the body),
`POST /admin/games/import` (per question, with import context — see above), and `PUT
/admin/games/{id}/questions/{id}` (`update_question` merges the incoming body onto the existing
row and re-runs `QuestionCreate(**merged)` whenever the body touches `type`, `grading_type`,
`config`, `answer_data`, or `prompt_image` — the "does not run on PUT" claim this doc used to make
was already stale by T7's own PUT/POST symmetry fix, before T8 extended the same merge to cover
`prompt_image` too; see `routers/CLAUDE.md`). A failure becomes the usual 422 `VALIDATION_ERROR`
(create) or a 422 `HTTPException` "Invalid question structure: ..." (PUT) / "Question N invalid:
..." (import).

Not checked: that at least one option can reach `points_value`, that a `true_false` answer's two
values are numbers, `config` for fill_in_the_blank (the seed data sets `maxLength`) and true_false,
that `numeric_estimate`'s `correctValue` falls within any particular range, and — for images —
that the declared `contentType` matches the actual bytes (no magic-byte sniffing anywhere in this
app, a documented accepted gap; see `docs/plans/t8-image-support.md`).

### Room creation (`RoomCreateRequest`)

The body of `POST /api/game/rooms`: `{game_id, course_id}`, both required integers, unknown fields
rejected. Pydantic's default coercion turns a numeric string such as `"5"` into `5`; anything that is
not an integer is a 422. `positive` is a field validator (`@field_validator("game_id", "course_id")`):
it runs once per listed field, after that field's type check, and receives only that field's value.
It raises `ValueError("must be a positive integer")` for 0 or a negative number, which becomes the
usual 422 `VALIDATION_ERROR` naming the field (`loc: ["body", "game_id"]`, message prefixed
"Value error, ").

It is a sanity filter and nothing more. IDs are autoincrement and start at 1, so a value <= 0 can
never match a row; without the validator a USER would get a 403 from the course-access check and an
ADMIN a 404. It does not check that the game or course exist or that the caller may use them: that
happens later in `game_service.create_room` (`assert_host_can_use_course`, then
`assert_host_can_use_game`). After those two access checks, `create_room` also rejects a game that
belongs to a different course than `course_id` (409 `CONFLICT`); the schema itself does not check
this.

Field validator vs model validator: `positive` looks at one field in isolation, so a request with
both IDs invalid gets two errors (one per field). `QuestionCreate.validate_structure` is a model
validator that sees the whole object and stops at the first problem. The other validators in this
package: `UserCreate` / `UserUpdate` `lower_username` (field validators that lowercase rather than
reject) and `LoginRequest.check_credentials` (model validator: needs username + password, or a
netid).

## Gotchas

- **`QuestionUpdate` itself has no validator** (every field optional) — but `admin.update_question`
  re-validates via `QuestionCreate.validate_structure` on a merged dict whenever the body touches
  `type`/`grading_type`/`config`/`answer_data`/`prompt_image`, so PUT is not actually unguarded; see
  "Where it runs" above and `routers/CLAUDE.md`. The guard condition and the merge dict must list
  the same fields — T8's own goldfish test caught a version of this bug where `prompt_image` was in
  the merge dict but not the guard, so a `prompt_image`-only PUT skipped validation entirely.
- **The validator checks shape, not meaning.** See "Not checked" under Question validation above.
  `multi_select` allows negative `answer_points`; `multiple_choice` requires >= 0.
- **The question-type list lives here, not in the DB.** It is the regex on `type`:
  `multiple_choice | true_false | fill_in_the_blank | multi_select | click_region |
  numeric_estimate`. `models/Question.type` is a free string, so adding a type means editing this
  regex (on both `QuestionCreate` and `QuestionUpdate`) and the scoring code in
  `services/game_service.py` and `websocket/gateway.py`.
- **`answer_data` key casing differs by type.** `answer_points` (snake_case) for multiple_choice,
  true_false and multi_select; camelCase for the other three: `acceptedAnswers`, `answerPoints`,
  `editDistance` for fill_in_the_blank; `target`, `fullCreditRadius`, `partialCreditRadius`,
  `partialCreditRatio` (plus `image`, or `imageUrl` only under import, in `config`) for
  click_region; `correctValue`, `fullCreditTolerance`, `partialCreditTolerance`,
  `partialCreditRatio` for numeric_estimate.
- **Length limits do not match the DB.** `RosterRowIn.netid` and `RosterEntryPatch.netid` allow 100
  chars, but `CourseRoster.netid` is `String(50)`.
- **`QuestionPublic` has no users and is out of date.** No module references it. The live
  NEW_QUESTION payload is built by hand in `websocket/gateway.py` and differs from it: the gateway
  does send `gradingType` (and `editDistance` for fill-in-the-blank), even though this class's
  comment says `grading_type` is never exposed. Only `answer_data` is actually withheld.
- **`TempTokenResponse.needs_onboarding` is dead.** It is never set or read anywhere in the repo.
- **"Dev only" for netid login is not enforced here.** `LoginRequest` accepts `netid` alone; the
  router rejects it outside development.
- Usernames are lowercased by validators; passwords are 8-72 chars. `UserWithAccessResponse.course_access`
  is an untyped `list[dict]`.
