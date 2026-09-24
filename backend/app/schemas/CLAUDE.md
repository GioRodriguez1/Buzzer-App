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
| `multiple_choice` | `options`: a list of >= 2 items | `answer_points`: list, one number >= 0 per option |
| `true_false` | nothing checked | `answer_points`: dict whose keys are exactly `"true"` and `"false"` |
| `fill_in_the_blank` | nothing checked | `acceptedAnswers`: non-empty list of non-blank strings; `answerPoints`: list of numbers >= 0, same length; `editDistance`: int >= 0, optional (default 0) |
| `multi_select` | `options`: a list of >= 2 items | `answer_points`: list, one number per option (negatives allowed) |
| `click_region` | `imageUrl`: non-empty string (checked regardless of grading type) | `target`: `{x, y}`, both numbers in `[0, 1]`; `fullCreditRadius`: number > 0; `partialCreditRadius`: number >= `fullCreditRadius`; `partialCreditRatio`: number in `[0, 1]` |
| `numeric_estimate` | nothing checked | `correctValue`: number; `fullCreditTolerance`, `partialCreditTolerance`: numbers with `0 <= fullCreditTolerance <= partialCreditTolerance`; `partialCreditRatio`: number in `[0, 1]` |

`COMPLETENESS` questions skip the `answer_data` checks (any answer earns full points); the
`options` rule for multiple_choice and multi_select and the `imageUrl` rule for click_region still
apply (those are `config` checks, not `answer_data` checks, so they run unconditionally).

Example from `scripts/seed_demo.py`: `config.options = ["Mars", "Jupiter", "Saturn", "Neptune"]` with
`answer_points = [0, 0, 1, 0]` and `points_value = 1` makes Saturn the only full-credit answer.
`answer_points[i]` is the points earned by picking option `i`; for multiple_choice the scorer counts
an answer as correct only when its points equal `points_value`.

Where it runs: `POST /admin/games/{id}/questions` (FastAPI builds `QuestionCreate` from the body) and
`POST /admin/games/import` (the handler calls `QuestionCreate(**q)` per question and reports a
failure as a 422 `HTTPException`, "Question N invalid: ..."). On the create route a failure becomes
the usual 422 `VALIDATION_ERROR`, with the message in `detail` prefixed "Value error, ". It does not
run on `PUT`.

Not checked: what an option is (its items can be any value), that at least one option can reach
`points_value`, that a `true_false` answer's two values are numbers, `config` for
fill_in_the_blank (the seed data sets `maxLength`) and true_false, that `imageUrl` is a well-formed
or reachable URL, and that `numeric_estimate`'s `correctValue` falls within any particular range.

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
`assert_host_can_use_game`).

Field validator vs model validator: `positive` looks at one field in isolation, so a request with
both IDs invalid gets two errors (one per field). `QuestionCreate.validate_structure` is a model
validator that sees the whole object and stops at the first problem. The other validators in this
package: `UserCreate` / `UserUpdate` `lower_username` (field validators that lowercase rather than
reject) and `LoginRequest.check_credentials` (model validator: needs username + password, or a
netid).

## Gotchas

- **Question structure is validated on create and import only.** `QuestionCreate.validate_structure`
  checks `config` / `answer_data` per question type, and `POST /admin/games/import` goes through it.
  `QuestionUpdate` has no such validator (every field optional) and `admin.update_question` assigns
  fields as given, so a PUT can leave a question malformed, e.g. changing `type` without a matching
  `config`.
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
  `partialCreditRatio` (plus `imageUrl` in `config`) for click_region; `correctValue`,
  `fullCreditTolerance`, `partialCreditTolerance`, `partialCreditRatio` for numeric_estimate.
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
