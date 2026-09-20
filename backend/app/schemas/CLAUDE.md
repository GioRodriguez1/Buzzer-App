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

## Gotchas

- **Question structure is validated on create and import only.** `QuestionCreate.validate_structure`
  checks `config` / `answer_data` per question type, and `POST /admin/games/import` goes through it.
  `QuestionUpdate` has no such validator (every field optional) and `admin.update_question` assigns
  fields as given, so a PUT can leave a question malformed, e.g. changing `type` without a matching
  `config`.
- **The validator is partial.** `multiple_choice` and `multi_select` need `config.options` (>= 2).
  Answer keys are checked only when `grading_type` is ACCURACY; `COMPLETENESS` and `true_false`
  `config` are not checked. `multi_select` allows negative `answer_points`; `multiple_choice`
  requires >= 0.
- **The question-type list lives here, not in the DB.** It is the regex on `type`:
  `multiple_choice | true_false | fill_in_the_blank | multi_select`. `models/Question.type` is a
  free string, so adding a type means editing this regex and the scoring code.
- **`answer_data` key casing differs by type.** `answer_points` (snake_case) for multiple_choice,
  true_false and multi_select; `acceptedAnswers`, `answerPoints`, `editDistance` (camelCase) for
  fill_in_the_blank.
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
