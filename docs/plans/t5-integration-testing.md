# T5 — Integration Testing for T4 / T7 Host Capabilities

> Spec produced by the Elephant design-discussion process (`design-discussion` → `write-spec`).
> Goldfish-tested 2026-10-05; revised for findings A–H (see "Goldfish revisions" at the end).
> Owner: Giovanny Rodriguez. Branch: `feature/t5-integration-tests`
> (synced with `main` at `cc5e14f`, which includes Leo's T5 commit `5ee2783`).

## Problem

T5 (see `instructions.md` T5, `rubric.md` R5) requires that the new capabilities from T4, T7 and
T8 are covered by integration tests that run against the live Docker stack, assert behavior
rather than status codes, cover success, error and access-control cases, and leave existing
tests intact.

Leo's merged work (`tests/integration/test_image_questions.py`) already covers T8 thoroughly.
`test_game_flow.py` already covers T7 *scoring* during live gameplay. What is still untested
is almost all of **T4** — host session downloads, host roster management, host game management,
and course isolation — plus two T7 properties that only the live stack can show: hosts can author
the new types, and their scoring parameters survive export → import.

While designing this, we found a real T4 bug: **a room can be created for a game that belongs to
a different course** (details under "Production change"). This spec includes the one-line fix
and its regression test.

**Pre-implementation baseline** (on this branch after syncing with `main`, stack running):
`pytest tests/integration` → **78 passed, 2 skipped** (the two skips are the timer-expiry
scenarios that need `--fast`).

## Technical Plan

- **One new test file**, `tests/integration/test_host_capabilities.py`, with exactly **seven
  test functions** (some parametrized), listed under "Detailed Implementation".
- **Additions to `tests/integration/conftest.py`**: a `create_course` helper, a
  `create_host_user` helper, and a `make_host` fixture. Nothing already in `conftest.py` changes.
- **No changes at all to `tests/integration/test_image_questions.py`** (Leo's file) or to any
  other existing test, scenario or engine file.
- **One production change**: a course/game mismatch guard in
  `backend/app/services/game_service.py::create_room` that raises `ConflictError` (HTTP 409).
- **Context-doc updates** (per `.claude/rules/context-sync.md`), all four describing the new 409:
  - `backend/app/services/CLAUDE.md` — `create_room` entry;
  - `backend/app/routers/CLAUDE.md` — `POST /rooms` entry;
  - `backend/app/common/CLAUDE.md` — the `ConflictError` list of uses;
  - `backend/app/schemas/CLAUDE.md` — "Room creation (`RoomCreateRequest`)", which describes the
    checks `create_room` runs after schema validation.

### Requirement → test mapping

| # | Test function | Requirement it covers |
|---|---|---|
| 1 | `test_host_downloads_completed_session` | T4 download summary (HTML) and scores (CSV); T7 partial credit reaches the export |
| 2 | `test_session_downloads_denied` | T4 download access control |
| 3 | `test_host_manages_game_end_to_end` | T4 game management, games tied to courses, shared visibility; T7 host authoring and export/import of `numeric_estimate` / `click_region` |
| 4 | `test_new_type_update_is_validated` | T7 "check whether update enforces the same structural validation as create" |
| 5 | `test_host_manages_roster` | T4 roster management (add / deactivate via import, update) |
| 6 | `test_outsider_denied_course_management` | T4 access control: a host of another course is denied everything course-scoped |
| 7 | `test_multi_course_host_cannot_cross_courses` | T4 games tied to courses — regression test for the mismatch fix, plus roster-entry isolation |

### Why no additional T8 tests

`test_image_questions.py` on `main` already covers T8 end to end:
- images round-trip on create, for all three fields (`prompt_image`, an option, `click_region`'s
  `config.image`);
- invalid input is rejected: oversized, bad base64, disallowed content type, malformed option,
  `click_region` without an image;
- PUT edge cases: prompt-image-only validation, clearing with an explicit null, preserving the
  image on unrelated updates;
- export → import keeps images, and legacy v1 files still import;
- the full matrix of 401 / 403 / 422-only-when-authorized across both the admin API and the host
  API (`/api/game`), for list, create, update, delete, export and import;
- a positive control in which a course HOST performs every image operation.

Adding more would duplicate his work. Test 3 does use a `click_region` with an image, but it
asserts T7 scoring parameters, not image handling.

## Alternatives

- **Move Leo's `make_host` / `guest_token` / `_create_course` into `conftest.py`.** This is the
  idiomatic end state, but it means deletions in a teammate's test file inside this merge
  request. Reviewers checking "existing tests not deleted or weakened" would have to audit it,
  and it risks merge conflicts. Rejected.

  Instead, conftest gets its own `make_host`. pytest's override rule (a fixture defined in a test
  module overrides a same-named conftest fixture *within that module*) means Leo's copy keeps
  serving his tests unchanged. His copy becomes redundant and he can delete it in his own
  follow-up commit. Known cost: about 35 duplicated lines until then.
- **Import fixtures from `test_image_questions.py`.** Rejected: it couples two test modules, ruff
  flags it (F401/F811), and a rename on Leo's side would break these tests.
- **A private `make_host` copy inside the new test file.** Rejected: the next test file would
  need to copy it again.
- **xfail the cross-course bug instead of fixing it.** Rejected: "games are tied to their course"
  is a graded T4 criterion (R4). Shipping a known failure of a requirement we own is worse than a
  small guarded fix.
- **Have the server ignore `course_id` and take the course from the game.** Rejected: it silently
  changes the API contract, and it hides a client bug instead of reporting it.
- **422 instead of 409 for the mismatch.** Rejected on the project's own conventions, not
  preference:
  - 422 appears only for request shapes that are invalid on their own (FastAPI's
    `RequestValidationError`, handled in `common/exceptions.py`) and for routers translating a
    question/import `ValueError` into `HTTPException(422)`.
  - A mismatch is two valid, existing ids that conflict with stored state, detected in the
    service layer. That is exactly the case of `reorder_questions`' "order list must contain
    exactly the IDs of all questions in this game" `ConflictError` (409). The same category
    covers the room limit and starting a game in the wrong state.
  - Raising a 422 from the service layer would need `HTTPException` inside a service or a new
    error class. Both break the existing layering.
- **Filter the host UI's quiz dropdown by the selected course** (the real UX fix). Out of T5's
  scope because it's a frontend change. Recorded as a follow-up under "Known open risks". The
  server guard is the actual protection either way.
- **Make game deletion clear the sessions' Redis state** (so the existing suite stops leaving
  COMPLETED `room:*` keys behind). Rejected for T5: it changes existing deletion behavior in both
  routers and is outside this contribution's scope. Recorded under "Known open risks" as a
  follow-up; T5's own leak check is scoped to the new file instead (Verification step 5).
- **Larger coverage that was considered and excluded**: see "Intentionally excluded coverage".

## Detailed Implementation

### Production change — course/game mismatch guard

**The bug.** `game_service.create_room(db, redis, host, game_id, course_id, max_rooms)` runs
`assert_host_can_use_course(db, host, course_id)` and then
`assert_host_can_use_game(db, host, game_id)`. The second check authorizes against the *game's
own* course. Nothing compares `game.course_id` with the `course_id` in the request.

So a user who may host both course A and course B (any ADMIN, or a USER with HOST on both) can
create a session with `course_id=A` running B's game. Player authorization at join time
(`game_service.authorise_player`) checks `session.course_id`, so A's roster can then play B's
game.

**This happens through the real UI.** `frontend/host/src/pages/HomePage.tsx`:
- loads courses from `GET /api/game/my-courses` and games from `GET /api/game/games` as two
  independent lists;
- does not filter the quiz dropdown by the selected course (its `Game` type is just
  `{id, title}`);
- has `createRoom()` POST both ids to `/game/rooms` exactly as selected.

Single-course hosts are protected only by the auto-select.

**Rejecting a mismatch is safe:**
- every legitimate caller already sends matching pairs (`scripts/seed_demo.py`,
  `scripts/smoke_test_websocket.py`, `tests/integration/conftest.py::create_room`);
- `games.course_id` is `NOT NULL` (`backend/app/models/game.py`);
- `HomePage.createRoom` already shows any error through `setError`.

**The change**, in `backend/app/services/game_service.py::create_room`:

1. Leave the two existing access checks first, unchanged and in their current order.
2. **Immediately after them**, load the game (`await db.get(Game, game_id)`; the access check
   already proved it exists). If `game.course_id != course_id`, raise
   `ConflictError(f"Game {game_id} does not belong to course {course_id}")`.
   `ConflictError` is already imported in this module.
3. Everything after that stays as is: the `MAX_ROOMS` count (reads `KEYS room:*`), the stray
   `await db.get(Game, game_id)`, `generate_room_code(redis)`, the `GameSession` insert and
   flush, and `state.set_room_state(...)`. Do not touch the stray `db.get`; this change is kept
   minimal.

**Why this exact ordering:**
- **After the access checks.** An outsider (no HOST on the requested course or the game's course)
  must still get **403**, not 409. Otherwise the 409 would tell them that game X belongs to some
  other course. Test 6's `create_room` case enforces this.
- **Before the room-limit count.** A mismatch reports the mismatch, not "Maximum of N concurrent
  rooms reached".
- **Before Redis room allocation and MySQL session creation.** These are
  `generate_room_code` → `GameSession` insert → `set_room_state`. A rejected request must leave no
  `room:{code}` key and no `game_sessions` row. `get_db` would roll back the MySQL insert on an
  exception, but the Redis write would not roll back, so the guard must run before both. Test 7
  verifies this.

**Known UI limitation (not fixed here):** the host's `frontend/host/src/lib/api.ts` reads only
`detail` from error bodies, while `BuzzerError` responses are `{"error", "message"}`. The host
will therefore see "HTTP 409", not the message. This already affects every `ConflictError` (for
example the room limit) and is listed under "Known open risks".

**Commits.** No commit contains a failing test. The red step is done locally and recorded, not
committed:

1. **Commit 1 — test infrastructure and tests 1–6.** The `conftest.py` additions and
   `test_host_capabilities.py` with tests 1–6 only. All of these pass against the current,
   unguarded backend (test 6's `create-room` case already gets 403 from the access checks). The
   branch is green.
2. **Red check (local, not committed).** Add test 7 to the file without the guard, and run
   `pytest tests/integration/test_host_capabilities.py::test_multi_course_host_cannot_cross_courses`.
   It must fail at Part 1 step 2 (gets 201, expects 409). Save the failing assertion line.
   Test 7 cleans up the session its unguarded request creates (see test 7, step 2), so the red
   run leaves no room behind.
3. **Commit 2 — fix and regression test together.** Add the guard to `game_service.create_room`,
   keep test 7, and update the four context docs. With all of these in place the whole file
   passes. The commit message quotes the failing assertion from step 2, so the history shows the
   fix and its regression test side by side and records that the test failed without the fix.

### `tests/integration/conftest.py` additions

All of these use the existing module style: plain `httpx` calls, `timeout=10.0`, assertion
messages that include `r.text`, and `_admin_headers(token)`.

1. **`create_course(base_url, admin_token, name) -> int`** — a plain helper next to
   `create_room` and `create_guest_tokens`.
   - `POST /api/admin/courses` with `{"name": f"{name} {uuid8}", "semester": "Test"}`.
   - Asserts 201 and returns `id`.
   - Courses have no delete endpoint (see Cleanup).
2. **`create_host_user(base_url, admin_token, course_ids) -> tuple[str, str]`** — a plain helper
   returning `(user_id, access_token)`.
   - `POST /api/admin/users` with `{"username": f"t5host_{uuid8}", "display_name": <same>,
     "password": "test-password-123"}` → assert 201. (`UserCreate`: the username matches
     `^[a-zA-Z0-9_-]+$` and is 3–50 chars; the password is 8–72 chars.)
   - For each course id: `POST /api/admin/users/{id}/course-access` with
     `{"course_id": cid, "role": "HOST"}` → assert 204.
   - `POST /api/auth/login` with `{"username", "password"}` → assert 200 and return
     `access_token`.
   - Login is rate-limited (5 per 15 min) **only outside development**. The compose stack
     hard-codes `APP_ENV=development`, so this is fine. Say so in a comment.
   - **Does not delete the user.** Callers own cleanup.
3. **`make_host` fixture (function scope)** — a factory with signature
   `make_host(course_id, *more_course_ids) -> str` (token).
   - The first positional argument matches Leo's `make_host(course_id)`, so the two stay
     drop-in compatible.
   - Calls `create_host_user` and records the user id.
   - Teardown: `DELETE /api/admin/users/{id}` for each recorded user. `user_course_access` rows
     cascade.
   - The docstring must say: *"`test_image_questions.py` defines its own `make_host`, which
     overrides this one inside that module (pytest fixture override). The duplication is
     intentional so this change doesn't touch that file. Delete that copy in a follow-up."*

### `tests/integration/test_host_capabilities.py`

Module docstring: states what it covers (T4 host capabilities, T7 host authoring and
export/import, the course/game mismatch regression), points at this spec, and says T8 is covered
by `test_image_questions.py`.

Shared constants at module top:

- **`_IMAGE`** = `{"data": base64("t5-fake-png"), "contentType": "image/png"}`. The backend checks
  base64 decoding and size only.
- **`_NUM_Q`**: a `numeric_estimate` / ACCURACY question:
  - prompt: "In what year did Apollo 11 land on the Moon?"
  - `config`: `{"unit": ""}`
  - `answer_data`: `{"correctValue": 1969, "fullCreditTolerance": 0,
    "partialCreditTolerance": 3, "partialCreditRatio": 0.5}`
  - `points_value`: 1000
- **`_CLICK_Q`**: a `click_region` / ACCURACY question:
  - prompt: "Tap the target."
  - `config`: `{"image": _IMAGE}`
  - `answer_data`: `{"target": {"x": 0.42, "y": 0.3}, "fullCreditRadius": 0.03,
    "partialCreditRadius": 0.08, "partialCreditRatio": 0.5}`
  - `points_value`: 1000
- These are plain dicts in the `POST .../questions` body shape (`type`, `grading_type`, `prompt`,
  `config`, `answer_data`, `points_value`). Prompts must be plain ASCII without `<`, `>`, `&` or
  quotes, because prompts are bleach-sanitized on write and HTML-embedded in the report.
- For `run_game`, build a `GameScenario` from `tests/integration/engine/scoring.py`
  (`QuestionSpec`, `PlayerScript`, `GameScenario`) with the same two question specs.

Every request uses `timeout=10.0`. Every assertion message includes the status code and `r.text`.

#### Fixture `completed_session` (module scope, synchronous)

**Purpose:** one real, finished session hosted by a **non-admin** host, shared read-only by
tests 1 and 2.

**Why it is self-contained:**
- It cannot use the function-scoped `make_host` or `game_setup`, so it calls the plain helpers
  directly.
- It is a sync fixture that runs the game with `asyncio.run(run_game(...))`. This avoids
  pytest-asyncio's loop-scope rules for module-scoped async fixtures. Tests 1 and 2 are sync.

**Setup** (assert each step with a message naming the step, so a setup failure is obvious rather
than showing up as unexplained errors in tests 1–2):

1. `course_id = create_course(base_url, admin_token, "T5 Downloads")`.
2. Course host:
   `host_user_id, host_token = create_host_user(base_url, admin_token, [course_id])`.
3. Co-host, used by test 2:
   `cohost_user_id, cohost_token = create_host_user(base_url, admin_token, [course_id])`.
4. The host (not the admin) creates the game: `POST /api/game/games` with
   `{"title": f"T5 Downloads {uuid8}", "description": "", "course_id": course_id}` → 201.
5. The host adds `_NUM_Q` then `_CLICK_Q` via `POST /api/game/games/{game_id}/questions` → 201
   each.
6. Room: `POST /api/game/rooms` with the host token and `{"course_id", "game_id"}` → 201. Keep
   both `room_code` and `session_id` from the response. Don't use conftest's `create_room`,
   because it returns only the code.
7. Two guests, created directly with `POST /api/auth/guest`, **not** via `create_guest_tokens`
   (which doesn't return names or emails). Use known, distinctive identities:
   - `T5GuestA-{uuid8}` / `t5guesta.{uuid8}@example.com`
   - `T5GuestB-{uuid8}` / `t5guestb.{uuid8}@example.com`

   Assert 200 for each and keep each `access_token`.
8. `asyncio.run(run_game(base_url=..., host_token=host_token, player_tokens=[tokA, tokB],
   room_code=..., scenario=...))`. Scenario answers:
   - Guest A: `{"value": 1969}` (full, 1000) and `{"x": 0.42, "y": 0.3}` (full, 1000).
     Total **2000**.
   - Guest B: `{"value": 1971}` (distance 2, partial, 500) and `{"x": 0.9, "y": 0.9}` (miss, 0).
     Total **500**.
9. Confirm completion: `GET /api/game/rooms/{room_code}` → `status == "COMPLETED"`.

**Yields** a dict: `session_id`, `room_code`, `course_id`, `game_id`, `host_token`,
`cohost_token`, `guests` (a list of `{name, email, token}` in A, B order), and the two prompts.

**Teardown** (admin token; each step runs even if an earlier one fails, e.g. via try/finally or
by ignoring each step's status):

1. `DELETE /api/game/sessions/{session_id}`. The admin passes the host-or-admin check. This is
   the **only** route that clears the room's Redis keys (`state.delete_room_state`), so it is
   required even for a COMPLETED session.
2. `DELETE /api/admin/games/{game_id}`.
3. `DELETE /api/admin/users/{host_user_id}` and `.../{cohost_user_id}`.
4. Guest users are not deleted. There is no route for it besides the admin guest merge, and the
   existing suite leaves its guests too.

#### Test 1 — `test_host_downloads_completed_session(completed_session, base_url)`

Use the **host's** token, not the admin's: this is the T4 host path.

- **Scores CSV:** `GET /api/game/sessions/{id}/export` → 200.
  - `content-type` starts with `text/csv`.
  - `content-disposition` contains `attachment`.
  - Parse with `csv.reader`. Header is **exactly** `["Player", "Q1", "Q2", "Total"]`.
  - Exactly 2 data rows. The `Player` column holds each guest's `display_name`:
    `export_service.build_session_csv` writes `display_name or username or netid or id`, and
    guests always have a display name. Map the rows by `Player` against the names in
    `completed_session["guests"]` (`T5GuestA-{uuid8}`, `T5GuestB-{uuid8}`); don't assume row order
    (export order is the order scores were first seen).
  - Compare scores **as floats**. `SessionScore.points_awarded` is a Float column, so cells look
    like `1000.0`.
  - Guest A: `Q1 = 1000`, `Q2 = 1000`, `Total = 2000`.
  - Guest B: `Q1 = 500`, `Q2 = 0`, `Total = 500`.
  - These expected numbers are **hard-coded**, not computed with `engine/scoring.py`. Otherwise a
    bug shared by the engine and the backend would agree with itself.
- **Summary HTML:** `GET /api/game/sessions/{id}/report` → 200.
  - `content-type` starts with `text/html`.
  - The body contains both question prompts.
  - The body contains `"2 / 2 answered"`. `report_service.build_session_report` renders
    `f"{answered} / {total_players} answered"` per question.
  - The body contains **neither** guest's display name **nor** email. The route's docstring
    promises "aggregate stats, no PII", and `report_service.py` never reads `display_name`,
    `email` or `netid`.
- Don't assert chart markup for these types. `report_service` renders no chart for
  `numeric_estimate` / `click_region`, which is a known gap from the T4 spec, not a T5 concern.

#### Test 2 — `test_session_downloads_denied` (parametrized)

**Parametrize** over endpoint ∈ {`export`, `report`} × caller, as a **single**
`@pytest.mark.parametrize("endpoint,caller", [...], ids=[...])` with 8 explicit cases, each id
`f"{endpoint}-{caller}"` (for example `test_session_downloads_denied[export-no-token]`,
`[report-same-course-cohost]`). A single explicit list keeps the ids readable and deterministic.
The callers are:
- `no-token`: no `Authorization` header → **401**.
- `guest-player`: guest A's token, a player in this very session → **403** (`require_user`
  rejects guests).
- `same-course-cohost`: `cohost_token`, a HOST of the same course who did not host this session
  → **403** ("Only the session host…"). Downloads belong to whoever hosted the session, not to
  the course.
- `unknown-session`: the host token against a random `uuid4()` session id → **404**.

**Behavior beyond the status code:**
- For each non-404 denial, the body must not contain the CSV header (`Player,Q1`) or the HTML
  prompts. That is, no data leaks along with the error.
- **In the two `same-course-cohost` cases only:** before the denied request, download the same
  endpoint as the actual host (`host_token`) and keep the body. After the 403, download it as the
  host again and assert the body is byte-for-byte identical (for `export`, the CSV; for `report`,
  the HTML). This shows the denied co-host request did not change what the real host gets.

#### Test 3 — `test_host_manages_game_end_to_end(base_url, admin_token, make_host)`

Setup: `course_id = create_course(...)`, `host = make_host(course_id)`,
`peer = make_host(course_id)`. Track every created game id; delete them all in `finally` via
`DELETE /api/admin/games/{id}`.

1. **Create.** The host does `POST /api/game/games` with `{title, description: "", course_id}` →
   201, and the response's `course_id` equals `course_id`.
2. **Author the T7 types.** The host adds `_NUM_Q` and `_CLICK_Q` via
   `POST /api/game/games/{id}/questions` → 201 each. Record both ids.
3. **Shared visibility.** `GET /api/game/games` as `peer` includes the game id, so a second host
   of the same course sees a game they didn't create.
4. **Invalid reorder.** `POST /api/game/games/{id}/questions/reorder` with
   `{"order": [num_id]}` (incomplete) → **409**. Then `GET /api/game/games/{id}/questions`,
   sorted by `order_index`, still lists `[num_id, click_id]`.
5. **Valid reorder.** `{"order": [click_id, num_id]}` → 204. The list sorted by `order_index` is
   now `[click_id, num_id]`.
6. **Export.** `GET /api/game/games/{id}/export` → 200 with `format == "buzzer/game"`.
   `questions` is in the new order: `[click_region, numeric_estimate]` by `type`.
7. **Import.** `POST /api/game/games/import` with
   `files={"file": ("export.json", json.dumps(bundle), "application/json")}` and
   `data={"course_id": course_id}` → 201. Read the `game_id` from the response.
8. **Round-trip check.** Read the imported game's questions sorted by `order_index`. For each
   position, `type`, `grading_type`, `config` and `answer_data` equal the originals exactly. This
   covers `target`, the radii, the tolerances, `correctValue`, the ratios and `config.image`. A
   lost or changed scoring parameter would silently change grading.
9. **Delete.** The host does `DELETE /api/game/games/{imported_id}` and
   `DELETE /api/game/games/{id}` → 204 each. `GET /api/game/games` as the host then contains
   neither. In the `finally`, ignore 404s from the admin delete for games already deleted.

#### Test 4 — `test_new_type_update_is_validated` (parametrized over `_NUM_Q`, `_CLICK_Q`)

Parametrize with `ids=["numeric_estimate", "click_region"]`.

Setup: a course, `host = make_host(course)`, and a game created by the host (deleted in
`finally`). The host creates the parametrized question → 201.

- `PUT /api/game/games/{gid}/questions/{qid}` with **only** a broken `answer_data`:
  - `numeric_estimate`: `{"answer_data": {"correctValue": "not-a-number",
    "fullCreditTolerance": 0, "partialCreditTolerance": 3, "partialCreditRatio": 0.5}}`
  - `click_region`: `{"answer_data": {"target": {"x": 1.5, "y": 0.3}, "fullCreditRadius": 0.03,
    "partialCreditRadius": 0.08, "partialCreditRatio": 0.5}}`
  - Expect **422**. These match the rules in `schemas/admin.py::QuestionCreate.validate_structure`:
    "correctValue must be a number" and "target.x and target.y must be numbers in [0, 1]".
- Re-read through `GET .../questions`: the question's `answer_data` equals the original exactly.
  The rejected update persisted nothing.
- Why this test exists despite the unit tests: `tests/unit/test_question_validation.py` covers
  update symmetry against a **mocked** DB. This test runs the real merge of the request onto a
  stored row (`game_service.update_question`) through the host API. It is the **first test to
  cut** if scope must shrink.

#### Test 5 — `test_host_manages_roster(base_url, admin_token, make_host)`

Setup: `course_id = create_course(...)`, `host = make_host(course_id)`. Use netids
`t5a{uuid8}` and `t5b{uuid8}`, with matching `full_name`s and emails.

1. `POST /api/game/courses/{course_id}/roster/import` with `{"rows": [a, b]}` → 200, and
   `imported == 2`, `deactivated == 0`, `errors == []`.
2. `GET /api/game/courses/{course_id}/roster`: both netids are present with `is_active is True`.
3. Re-import `{"rows": [a]}` → 200 with `deactivated == 1`. This is T4's "deactivate via CSV
   upload": `roster_service.process_roster_rows` deactivates entries whose netid is missing from
   the upload.
4. List again: a is active, b is present with `is_active is False` (deactivated, not deleted).
5. `PATCH /api/game/courses/{course_id}/roster/{a_entry_id}` with
   `{"full_name": "T5 Renamed"}` → 200, and the response's `full_name` matches. Listing again
   shows the new name.

#### Test 6 — `test_outsider_denied_course_management` (parametrized over `action`)

Setup (inside the test, function-scoped):
- `course_id = create_course(...)` (the target);
- `other_course = create_course(...)`;
- the admin creates a game in `course_id` (`POST /api/admin/games` with `course_id`), deleted in
  `finally`;
- the admin imports a one-row roster into `course_id` via
  `POST /api/game/courses/{course_id}/roster/import` **with the admin token** (an ADMIN passes the
  course check, so there's no need for a separate admin roster route), then lists the roster to
  record the entry id;
- `outsider = make_host(other_course)`.

**Snapshot** (taken with the admin token before and after the action, must be equal):
- the target course's roster as `(id, netid, full_name, is_active)` tuples, via
  `GET /api/game/courses/{course_id}/roster` (an ADMIN passes the course check);
- the set of game ids with `course_id == course_id`, via `GET /api/admin/games`.

Sessions are not part of the snapshot. The `create-room` action's no-session check uses the
outsider's own `my-sessions`, described below.

**Actions** (the outsider's token; each must return **403**). Parametrize over the `action`
column with `ids` equal to the action names, giving cases such as
`test_outsider_denied_course_management[get-game]`:

| action | request |
|---|---|
| `list-roster` | `GET /api/game/courses/{course_id}/roster` |
| `import-roster` | `POST /api/game/courses/{course_id}/roster/import` with one new row |
| `patch-roster` | `PATCH /api/game/courses/{course_id}/roster/{entry_id}` with `{"full_name": "Hacked"}` |
| `create-game` | `POST /api/game/games` with `{title, description: "", course_id}` |
| `get-game` | `GET /api/game/games/{game_id}`, then also the listing check below |
| `create-room` | `POST /api/game/rooms` with `{"course_id": course_id, "game_id": game_id}` |

- The `create-room` case also guards the guard's ordering: it must be **403**, never the new 409.
  Afterwards, the outsider's `GET /api/game/my-sessions` is `[]`.
- **Listing check, in the `get-game` case only:** after the 403 on the single game, the outsider's
  `GET /api/game/games` → 200 and does not include `game_id`. Listing filters games rather than
  returning 403, so this is the listing-level counterpart of the single-game denial. No other
  case repeats it.

#### Test 7 — `test_multi_course_host_cannot_cross_courses(base_url, admin_token, make_host)`

Setup:
- `course_a`, `course_b` via `create_course`;
- the admin creates `game_a` in A and `game_b` in B (deleted in `finally`);
- `host = make_host(course_a, course_b)`, a HOST of both, so access checks pass and only the
  course binding stands between the host and a cross-course room.

**Part 1 — rejected cross-course room, with no side effects.**
1. Before: `sessions_before = GET /api/game/my-sessions` (host token) — must be `[]`, since this
   is a fresh user. `rooms_before = GET /api/health` → `activeRooms`.
2. `POST /api/game/rooms` with `{"course_id": course_a, "game_id": game_b}` → **409**. Body
   `error == "CONFLICT"`; `message` mentions the game/course mismatch. **Before** asserting the
   status, if the response is 201 (the unguarded backend), record its `session_id` so the test's
   `finally` deletes it. Without this, the red run in "Commits" would leave a LOBBY room behind.
3. **MySQL, no side effect:** `GET /api/game/my-sessions` is still `[]`. Every session records
   `host_user_id`, so a leaked `game_sessions` row would appear here.
4. **Redis, no side effect:** `GET /api/health` → `activeRooms == rooms_before`. `activeRooms`
   counts every `room:*` key, so a leaked `set_room_state` would increase it.

**Part 2 — positive control (matching pair).** This proves both side-effect checks can actually
detect a room, so Part 1's checks are not trivially true.
5. `POST /api/game/rooms` with `{"course_id": course_a, "game_id": game_a}` → **201**. Keep
   `session_id` and `room_code`.
6. `GET /api/game/my-sessions` now has exactly one entry, with that `session_id` and
   `status == "LOBBY"`. `activeRooms == rooms_before + 1`.
7. `GET /api/game/rooms/{room_code}` → `course_id == course_a`.
8. In a `finally`, `DELETE /api/game/sessions/{session_id}` (host token; the host owns it) → 204,
   for this session and any session recorded in step 2.
   Then `activeRooms == rooms_before` again, which also shows that the cleanup path really clears
   Redis.

**Part 3 — roster entry isolation, same two-course host.**
9. The admin imports one roster row into A (`POST /api/game/courses/{course_a}/roster/import`
   with the admin token), then lists A's roster to record the entry id and its `full_name`.
10. The host does `PATCH /api/game/courses/{course_b}/roster/{a_entry_id}` with
    `{"full_name": "Wrong Course"}` → **404**. The route looks entries up by
    `(roster_id, course_id)` together.
11. A's roster, listed by the admin, still shows the original `full_name`.

**Caveat on the Redis check:** `activeRooms` is global. The before/after equality is sound because
the integration suite runs serially. In theory a room left over from an earlier run, or from an
earlier `game_setup`-based test in this run (see "Known open risks"), could expire (90-min TTL)
between the two reads. That is unlikely, and it is accepted rather than coupling the
tests to `docker exec redis-cli`.

### Cleanup strategy (summary)

| Resource | How it's cleaned up | Notes |
|---|---|---|
| Sessions + Redis room state | `DELETE /api/game/sessions/{id}` in teardown / `finally` | The only path that runs `state.delete_room_state`. Required even for COMPLETED sessions. Leaked LOBBY rooms count toward `MAX_ROOMS` (50) for 90 min. `DELETE .../games/{id}` deletes sessions in MySQL but **not** their Redis keys. |
| Games (created and imported) | `DELETE /api/admin/games/{id}` in `finally` (ignore 404 when the test already deleted it) | Questions, sessions and scores go with the game in MySQL. |
| Host users | `make_host` teardown / `completed_session` teardown via `DELETE /api/admin/users/{id}` | `user_course_access` cascades. Their sessions are already deleted by then. |
| Guest users | Not deleted | No delete route. Same as the existing suite. |
| Courses | **Not deleted** | There is no delete-course endpoint (`routers/CLAUDE.md`). Names carry a uuid tag so runs never collide. They hold no Redis state. |
| Roster rows | **Not deleted** | No delete route; they live under their leftover course. Inert. |

**Order matters:** delete sessions before games, and games before users. Every created name
carries a `uuid4().hex[:8]` tag.

### Intentionally excluded coverage

| Excluded | Why |
|---|---|
| More T8 tests | Fully covered by `test_image_questions.py` (see above). |
| 422s on *create* for malformed `numeric_estimate` / `click_region` | Covered by `tests/unit/test_question_validation.py` against the real FastAPI app. The live stack adds nothing for create. |
| Host-API 403s for questions and images | Covered by Leo's access-control matrix. |
| 403s on admin-only user and course routes | `require_admin` predates T4 and is unchanged. Leo already shows a course HOST gets 403 from `/api/admin`. |
| Socket-join enforcement for non-enrolled players | `authorise_player` predates T4. Test 7 makes the course it checks against correct. Testing it needs raw socket plumbing for little gain. |
| `GET /api/game/my-sessions` personal scoping as its own test | A listing. Test 2's same-course 403 proves the stronger property, and test 7 uses `my-sessions` as its MySQL probe. |
| Wrong-typed socket answers for T7 types | Real behavior, but it would require changing `engine/scoring.py` and the scenario model, for a case `calculate_score` already guards. |
| Guest access to rooms | **Intended behavior, not tested further.** A guest may join any LOBBY/IN_PROGRESS room with its code: the code is the permission, and guests have no course. Guests are denied every host and admin API (Leo's tests; test 2 for downloads). |
| HTML report snapshots or chart markup; the Canvas CSV format | Brittle and/or not T4. The Canvas format is admin-only. |
| Host UI filtering the quiz dropdown by course | A frontend change; see Known open risks. |

### Runtime budget

One extra full game per run (2 questions, 2 players, in `completed_session`). Everything else is
plain HTTP. Expect a few seconds on top of the baseline. No `--fast`-dependent tests are added.

## Known open risks

- **The host UI shows "HTTP 409", not the mismatch message**, because `frontend/host/src/lib/api.ts`
  reads only `detail`. This already affects every `BuzzerError`. Not fixed in T5.
- **The host UI still *offers* mismatched pairs.** The quiz dropdown is unfiltered. The server now
  rejects them, but the right UX is a follow-up: filter the quiz list by selected course. That
  needs `course_id` on the `HomePage` `Game` type; `GameResponse` already returns it.
- **The `completed_session` fixture is a single point of failure.** If its game fails, tests 1–2
  error together. This is accepted to keep it to one game; mitigated by per-step setup messages.
- **The global `activeRooms` probe** — see the caveat in test 7.
- **The existing suite leaves COMPLETED rooms in Redis (pre-existing, not fixed in T5).**
  `conftest.py::game_setup` tears down by deleting the game only, and `test_game_flow.py` never
  deletes its sessions. Game deletion removes the sessions from MySQL but not their
  `room:{code}` / `session:{id}:*` Redis keys. Each full run therefore leaves one COMPLETED
  `room:{code}` key per game-flow test (90-min TTL), and `session:{id}:*` keys with no TTL. These
  don't count toward `MAX_ROOMS`, which counts only LOBBY/IN_PROGRESS, but they do raise
  `/api/health` `activeRooms`. This is why the leak check (Verification step 5) covers only the new
  file. Follow-up: make both game-delete routes clear their sessions' Redis state, or have
  `game_setup` delete its sessions first.
- **Duplicate `make_host`** (conftest and Leo's module) until Leo deletes his copy.
- **Leftover courses and roster rows** accumulate across runs. Harmless, but visible in the admin
  UI of a dev stack.

## Verification

1. **Baseline, before any change:**
   `pytest tests/integration` → **78 passed, 2 skipped**.
2. **Commit 1 green:** with the conftest additions and tests 1–6, before the guard,
   `pytest tests/integration/test_host_capabilities.py` → **19 passed** (test 1: 1, test 2: 8,
   test 3: 1, test 4: 2, test 5: 1, test 6: 6).
3. **Red, then green** (see "Commits"): with test 7 added and no guard,
   `pytest tests/integration/test_host_capabilities.py::test_multi_course_host_cannot_cross_courses`
   **fails** at Part 1 step 2 (gets 201, expects 409). Quote that failure in commit 2's message.
   Then add the guard (the backend runs with `--reload`; otherwise
   `docker compose restart backend`), and the whole file → **20 passed**.
4. **No existing code or test changed:**
   - `git diff main -- tests/integration/test_image_questions.py tests/integration/test_game_flow.py
     tests/integration/scenarios tests/integration/engine tests/unit` must be empty.
   - `git diff main --numstat -- tests/integration/conftest.py` must show **0 deleted lines**.
     Reading `git diff main -- tests/integration/conftest.py` must show only `create_course`,
     `create_host_user` and `make_host` (plus any import line they need). No existing function,
     fixture, docstring or import changes, so `game_setup`, `create_room`,
     `create_guest_tokens`, `admin_token` and the stack handling behave as before.
   - The only change under `backend/` is the guard in `game_service.create_room`
     (`git diff main --stat -- backend/app` lists `services/game_service.py` plus the four
     `CLAUDE.md` files).
5. **Leak check, scoped to the new file:**
   - Read `GET /api/health` `activeRooms` → `r0`.
   - Run `pytest tests/integration/test_host_capabilities.py` → 20 passed; read `activeRooms` → `r1`.
   - Run it again right away → 20 passed; read `activeRooms` → `r2`.
   - Require `r1 <= r0` and `r2 <= r1`. The new tests delete every session they create, so they
     add no room keys. `<=` rather than `==` allows for older leftover rooms expiring during the
     run. Run nothing else against the stack in between.
   - The full suite is **not** held to this, because it leaves COMPLETED rooms behind from
     before T5 (see "Known open risks").
6. **Full suite, for regressions:** after the leak check, run `pytest tests/integration` once →
   **98 passed, 2 skipped** (the 78 baseline + 20 new). Its `activeRooms` growth comes from the
   existing game-flow tests and is expected.
7. `pytest tests/unit` still passes. `ruff check backend/` and `ruff format --check backend/` are
   clean (CI's `python-lint` job). Ruff on `tests/` is not in CI, but run `ruff check tests/` and
   keep it clean.
8. Context docs updated, all in commit 2:
   - `backend/app/services/CLAUDE.md` — `create_room`: the mismatch → 409, and its place in the
     order of checks (after both access checks, before the room limit and any Redis or MySQL
     write);
   - `backend/app/routers/CLAUDE.md` — `POST /rooms`: may 409 on a course/game mismatch;
   - `backend/app/common/CLAUDE.md` — `ConflictError`'s list of uses gains "a game that does not
     belong to the requested course";
   - `backend/app/schemas/CLAUDE.md` — "Room creation": after the two access checks,
     `create_room` also rejects a game from a different course (409); the schema itself does not
     check this.

## Goldfish revisions (2026-10-05)

| Finding | Change |
|---|---|
| A — full-suite leak check fails on existing COMPLETED-room leftovers | Leak check (Verification 5) now runs only the new file twice, requiring `activeRooms` not to rise. The full suite runs once afterwards, for regressions only. The existing leak is a known risk with a follow-up; game deletion and `test_game_flow.py` are unchanged (Alternatives). |
| B — commit plan contradicted red/green | Two green commits, with a local, uncommitted red run between them ("Commits"). Test 7 cleans up a session the unguarded backend creates. |
| C — context docs missing | `common/CLAUDE.md` and `schemas/CLAUDE.md` added to the update list and Verification 8. |
| D — "after all denials" | Host re-download before and after the 403, in the `same-course-cohost` cases only. |
| E — listing check placement | Fixed to the `get-game` case. |
| F — CSV `Player` column | Stated to be the guest's `display_name`. |
| G — conftest unchecked | Verification 4: 0 deleted lines and additions-only review of `conftest.py`. |
| H — readable ids | Explicit ids for tests 2, 4 and 6; expected counts now 19 → 20 new, 98 total. |
