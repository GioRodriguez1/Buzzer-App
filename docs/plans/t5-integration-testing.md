# T5 — Integration Testing for T4 / T7 Host Capabilities

> Spec produced by the Elephant design-discussion process (`design-discussion` → `write-spec`).
> Goldfish-tested twice on 2026-10-05; revised for round 1 findings A–H and round 2 findings A–F
> plus minors (see the two "Goldfish revisions" sections at the end).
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
| 7 | `test_multi_course_host_cannot_cross_courses` | T4 games tied to courses — regression test for the mismatch fix, the guard's position after `assert_host_can_use_game`, plus roster-entry isolation |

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
- **After the access checks.** A caller without HOST on the requested course, *or* without HOST
  on the game's actual course, must still get **403**, not 409. Otherwise the 409 would tell them
  that game X belongs to some other course. Two tests pin this, one per check:
  - Test 6's `create-room` case: an outsider with no HOST on the requested course → 403 from
    `assert_host_can_use_course`. On its own this does **not** prove the guard comes after
    `assert_host_can_use_game`, because the first check already rejects.
  - Test 7's `host_a_only` step: a HOST of course A only, requesting `(course_a, game_b)` → 403
    from `assert_host_can_use_game`. If the guard were placed between the two access checks, this
    caller would get 409 and the step fails. This is the assertion that pins the ordering.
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
   It must fail at Part 1 step 3 (`host_multi`'s mismatch request: gets 201, expects 409). Step 2
   (`host_a_only` → 403) passes even without the guard, because `assert_host_can_use_game`
   already rejects. Save the failing assertion line. Test 7's outer `finally` deletes the session
   the unguarded request creates and contains no assertions, so the red run reports exactly that
   failure and leaves no room behind.
3. **Commit 2 — fix and regression test together.** Add the guard to `game_service.create_room`,
   keep test 7, and update the four context docs. With all of these in place the whole file
   passes. The commit message quotes the failing assertion from step 2, so the history shows the
   fix and its regression test side by side and records that the test failed without the fix.

### `tests/integration/conftest.py` additions

All of these use the existing module style: plain `httpx` calls, `timeout=10.0`, assertion
messages that include `r.text`, and `_admin_headers(token)`.

**Existing fixture scopes (checked in `conftest.py`, not assumed):**
- `base_url` is `@pytest.fixture(scope="session")`, line 66.
- `docker_stack` is `scope="session"`, line 100.
- `admin_token` is `scope="session"`, line 134, and depends on `docker_stack` and `base_url`.
- `game_setup` is function-scoped, line 175.

A module-scoped fixture may depend on session-scoped fixtures, so `completed_session` (module
scope) can take `base_url` and `admin_token` directly, and the design is unchanged. It must not
take `make_host` or `game_setup`, which are function-scoped (pytest would raise
`ScopeMismatch`). `tests/integration/pytest.ini` sets `asyncio_mode = auto`. That doesn't affect a
**sync** fixture calling `asyncio.run`, because sync fixtures run outside any event loop.

**How test modules reach the plain helpers.** `tests/integration/` is a package (it has an
`__init__.py`), and the existing modules use a relative import from conftest:
`test_game_flow.py:21` has `from .conftest import create_guest_tokens, create_questions,
create_room`, and `test_image_questions.py:48` has `from .conftest import _admin_headers`.
`test_host_capabilities.py` does the same:
`from .conftest import _admin_headers, create_course, create_host_user`. Fixtures (`base_url`,
`admin_token`, `make_host`) are requested by parameter name as usual, never imported.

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
  `run_game(base_url, host_token, player_tokens, room_code, scenario)` is in
  `tests/integration/engine/orchestrator.py:24`. Each `PlayerScript.responses[i]` is the
  `answer_data` dict submitted for question `i`.
- **Where the answer payload shapes come from.** `numeric_estimate` answers are `{"value": <number>}`
  and `click_region` answers are `{"x": <0..1>, "y": <0..1>}`. The existing T7 scenario helpers
  establish these shapes in `tests/integration/scenarios/all_question_types.py`: `_correct`
  (line 241, e.g. line 254 `{"value": q.answer_data["correctValue"]}` and line 257
  `{"x": target["x"], "y": target["y"]}`), `_wrong` (264), `_partial` (294) and `_any` (311). The
  `TIERED_TYPES` scenario (line 466) runs them through `test_game_flow.py`. `_NUM_Q` and `_CLICK_Q`
  deliberately use the same `answer_data` as that file's `NUM_ACCURACY` and `CLICK_ACCURACY`
  specs, so the scoring rules have already been shown to work on the live stack.

Every request uses `timeout=10.0`. Every assertion message includes the status code and `r.text`.

#### Fixture `completed_session` (module scope, synchronous)

**Purpose:** one real, finished session hosted by a **non-admin** host, shared read-only by
tests 1 and 2.

**Why it is self-contained:**
- It cannot use the function-scoped `make_host` or `game_setup`, so it calls the plain helpers
  directly.
- It is a sync fixture that runs the game with `asyncio.run(run_game(...))`. This avoids
  pytest-asyncio's loop-scope rules for module-scoped async fixtures. Tests 1 and 2 are sync.

**Structure — cleanup survives a setup failure.** With a yield fixture, an exception raised before
the `yield` skips everything after it. So setup and the `yield` go inside **one `try/finally`**:

- **Before the `try`**, initialize every cleanup handle to `None`: `session_id`, `game_id`,
  `host_user_id` and `cohost_user_id`.
- **Inside the `try`**, assign each handle the moment its resource is created successfully (that
  is, right after the 201 or 200 assertion that returns its id), then continue. The `yield`
  comes last, inside the `try`.
- **The `finally`** runs both after a normal teardown and after a setup failure at any step,
  including `run_game` failing mid-game. It cleans up whatever exists, using the admin token:
  1. if `session_id` is not `None`: `DELETE /api/game/sessions/{session_id}`. This is the
     **only** route that clears the room's Redis keys (`state.delete_room_state`), so it is
     required even for a COMPLETED session. It works in any status, so a game that failed
     IN_PROGRESS or a room left in LOBBY is cleared too.
  2. if `game_id` is not `None`: `DELETE /api/admin/games/{game_id}`.
  3. if `host_user_id` is not `None`: `DELETE /api/admin/users/{host_user_id}`; the same for
     `cohost_user_id`.
- **Each cleanup call is wrapped on its own** (`try/except Exception`, logging a warning with
  the step name, and ignoring its status code). One failed cleanup step never stops the later
  ones, and the `finally` itself never raises, so it never replaces the original setup error.
- The course is never deleted (no route), and guests aren't either (see Cleanup).

**Setup** (inside the `try`; assert each step with a message naming the step, so a setup failure
is obvious rather than showing up as unexplained errors in tests 1–2):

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

**Teardown** is the `finally` described under "Structure" above. The admin passes the
host-or-admin check on the session delete. Guest users are not deleted: there is no route for it
besides the admin guest merge, and the existing suite leaves its guests too.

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
  endpoint as the actual host (`host_token`) and reduce it to its *semantic content* (defined
  below). After the 403, download it as the host again, reduce it the same way, and assert the
  two are equal. This shows the denied co-host request did not change what the real host gets.

**Why not byte-for-byte (checked in the source).** Neither download is byte-deterministic:
- **Report:** `report_service.build_session_report` sets
  `timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")` (line 514) and renders
  it in the footer `<div class="rpt-footer">Generated by Buzzer · {timestamp}</div>` (line 571).
  Two downloads that straddle a minute boundary differ. Its histogram is built from
  `player_totals` values in dict insertion order, which comes from a score query with no
  `ORDER BY` (lines 421–435).
- **CSV:** `export_service.build_session_csv` loads `SessionScore` rows with no `ORDER BY`
  (lines 37–40) and emits players in first-seen order (lines 42–48). MySQL doesn't guarantee that
  order between queries. The header, the cell values and the question order (by `order_index`)
  are deterministic.

**The exact comparisons:**
- **`export`:** parse with `csv.reader`. The semantic content is `(header, rows_by_player)`:
  - `header` is the first row as a list;
  - `rows_by_player` is a dict mapping each data row's `Player` cell to a tuple of its remaining
    cells converted with `float()`.
  
  Assert the before and after values are equal. Row order is ignored.
- **`report`:** the semantic content is a tuple of:
  1. `re.findall(r'<div class="q-stats">(.*?)</div>', body)` — the per-question
     "answered / correct" lines, in question order (questions are ordered by `order_index`);
  2. `re.findall(r'<div class="stat-value">(.*?)</div>', body)` — Players, Average Score, High
     Score, Max Possible, in that fixed order;
  3. one `bool` per prompt: whether it appears in the body.
  
  Assert the before and after tuples are equal, and that list 1 has exactly 2 entries and list 2
  has exactly 4, so the regexes can't trivially match nothing. The footer and the histogram are
  deliberately left out.

#### Test 3 — `test_host_manages_game_end_to_end(base_url, admin_token, make_host)`

Setup: `course_id = create_course(...)`, `host = make_host(course_id)`,
`peer = make_host(course_id)`. Track every created game id; delete them all in `finally` via
`DELETE /api/admin/games/{id}`.

1. **Create.** The host does `POST /api/game/games` with `{title, description: "", course_id}` →
   201, and the response's `course_id` equals `course_id`.
2. **Author the T7 types.** The host adds `_NUM_Q` and `_CLICK_Q` via
   `POST /api/game/games/{id}/questions` → 201 each. Record both ids.
   - **2b. Edit scoring.** The host does `PUT /api/game/games/{id}/questions/{num_id}` with
     `{"answer_data": ...}`: `_NUM_Q`'s full `answer_data` with `partialCreditTolerance` changed
     from 3 to 5 → **200**, and the response's `answer_data` equals the edited dict. Then
     `GET /api/game/games/{id}/questions` shows the question's `answer_data` equal to the edited
     dict, so the edit persisted. This is T4's "edit … questions and their scoring" on the success
     path (test 4 covers the rejected path). Because steps 4–8 read the questions after this edit,
     the export → import round-trip in step 8 also shows the edited scoring configuration survives
     the round trip.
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
   `data={"course_id": course_id}` → 201. Read the new id from the response's **`game_id`** field.
   The host route returns exactly `{"game_id": game.id}` (`backend/app/routers/game.py:305`), not
   `id`.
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

- The `create-room` case must be **403**, never the new 409. Afterwards, the outsider's
  `GET /api/game/my-sessions` is `[]`. This pins only the guard's position after
  `assert_host_can_use_course`. Its position after `assert_host_can_use_game` is pinned by test 7
  (`host_a_only`).
- **Listing check, in the `get-game` case only:** after the 403 on the single game, the outsider's
  `GET /api/game/games` → 200 and does not include `game_id`. Listing filters games rather than
  returning 403, so this is the listing-level counterpart of the single-game denial. No other
  case repeats it.

#### Test 7 — `test_multi_course_host_cannot_cross_courses(base_url, admin_token, make_host)`

Setup:
- `course_a`, `course_b` via `create_course`;
- the admin creates `game_a` in A and `game_b` in B;
- `host_multi = make_host(course_a, course_b)`: a HOST of **both** courses, so both access checks
  pass and only the course binding stands between this host and a cross-course room. Used for
  the mismatch regression and Part 3.
- `host_a_only = make_host(course_a)`: a HOST of **course A only**. Used for the ordering check
  in Part 1 step 2.

This adds no test function and no parametrized case. Test 7 is still one test.

**Structure — one outer `try/finally`, cleanup only.**
- Before the `try`: `created_session_ids: list[str] = []` and `created_game_ids: list[int] = []`.
- The `try` starts **before the game creation** and covers every step below (Parts 1–3). Any
  request that could create a session is therefore inside it, including the red run's unguarded
  201.
- **Every `POST /api/game/rooms` in this test**, whatever status it is *expected* to return,
  records the session before asserting anything: `if r.status_code == 201:
  created_session_ids.append(r.json()["session_id"])`. That covers steps 2, 3 and 6. Each game id
  is appended to `created_game_ids` right after its 201.
- **The `finally` cleans up and never asserts:**
  1. for every id in `created_session_ids`: `DELETE /api/game/sessions/{id}` with the **admin**
     token (the admin passes the host-or-admin check whichever host created it);
  2. for every id in `created_game_ids`: `DELETE /api/admin/games/{id}`.
  
  Each call is wrapped on its own (`try/except Exception`, ignoring the status code, so a 404 on
  a session already deleted on the success path is fine), so one failure never skips the rest.
  No `assert` and nothing that can raise reaches the end of the `finally`. The original failure,
  for example the red run's "expected 409, got 201", is always the one pytest reports.
- `make_host`'s own teardown deletes both host users after the test, so after the sessions.

**Part 1 — rejected cross-course rooms, with no side effects.**
1. Before: `GET /api/game/my-sessions` for **both** `host_multi` and `host_a_only` — each must be
   `[]`, since they are fresh users. `rooms_before = GET /api/health` → `activeRooms`.
2. **Ordering check: authorized for the requested course, not for the game's course.**
   `host_a_only` does `POST /api/game/rooms` with `{"course_id": course_a, "game_id": game_b}` →
   **403**, `error == "FORBIDDEN"`. It must not be 409.
   - `assert_host_can_use_course(course_a)` passes for this host, so the 403 can only come from
     `assert_host_can_use_game(game_b)`.
   - If the mismatch guard were moved ahead of that check, this host would get a 409 and learn
     that `game_b` belongs to another course. This step is what pins the guard after **both**
     access checks.
   - It passes with or without the guard, so it doesn't change the red run's failure point.
3. **The mismatch regression.** `host_multi` does `POST /api/game/rooms` with
   `{"course_id": course_a, "game_id": game_b}` → **409**.
   - The body has `error == "CONFLICT"`, and `"does not belong to course"` is a substring of
     `message`. That is the stable part of the guard's message,
     `f"Game {game_id} does not belong to course {course_id}"`.
   - On the unguarded backend this request returns 201. Its session was already recorded (see
     Structure), and this assertion is the red run's intended failure.
4. **MySQL, no side effect:** `GET /api/game/my-sessions` is still `[]` for both `host_multi` and
   `host_a_only`. Every session records `host_user_id`, so a leaked `game_sessions` row would
   appear here.
5. **Redis, no side effect:** `GET /api/health` → `activeRooms == rooms_before`. `activeRooms`
   counts every `room:*` key, so a leaked `set_room_state` from step 2 or 3 would increase it.

**Part 2 — positive control (matching pair).** This proves both side-effect checks can actually
detect a room, so Part 1's checks are not trivially true.

6. `host_multi` does `POST /api/game/rooms` with `{"course_id": course_a, "game_id": game_a}` →
   **201** (the session is recorded first, as above). Keep `session_id` and `room_code`.
7. `GET /api/game/my-sessions` (`host_multi`) now has exactly one entry, with that `session_id`
   and `status == "LOBBY"`. `activeRooms == rooms_before + 1`.
8. `GET /api/game/rooms/{room_code}` → `course_id == course_a`.
9. **Explicit delete on the success path (not in the `finally`).** `host_multi` does
   `DELETE /api/game/sessions/{session_id}` → **204** (the host owns it). Then
   `GET /api/health` → `activeRooms == rooms_before`. This shows the cleanup path really clears
   Redis. The `finally` will try this delete again and get a 404, which it ignores.

**Part 3 — roster entry isolation, same two-course host.**

10. The admin imports one roster row into A (`POST /api/game/courses/{course_a}/roster/import`
    with the admin token), then lists A's roster to record the entry id and its `full_name`.
11. `host_multi` does `PATCH /api/game/courses/{course_b}/roster/{a_entry_id}` with
    `{"full_name": "Wrong Course"}` → **404**. The route looks entries up by
    `(roster_id, course_id)` together.
12. A's roster, listed by the admin, still shows the original `full_name`.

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
| The mismatch guard running **before the room-limit check** | Exercising it directly would mean filling `MAX_ROOMS` (50) with live LOBBY rooms in the shared dev stack, then showing a mismatch still gets 409 rather than "Maximum of 50 concurrent rooms reached". That is slow, it disrupts any other use of the stack, and it leaves 50 rooms to clean up for one ordering property. This ordering is instead set by the implementation (the guard sits right after the two access checks, before `redis.keys("room:*")`, per "The change" above) and recorded in `backend/app/services/CLAUDE.md`'s `create_room` entry (Verification 8). Code review checks it. Test 7's Redis no-side-effect check does cover the related property that the guard runs before any Redis or MySQL write. |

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
   **fails** at Part 1 step 3 (`host_multi`: gets 201, expects 409); step 2 (`host_a_only` → 403)
   has already passed. Quote that failure in commit 2's message. Afterwards `GET /api/health`
   `activeRooms` must be back to its pre-run value: the outer `finally` deleted the leaked
   session.
   Then add the guard (the backend runs with `--reload`; otherwise
   `docker compose restart backend`), and the whole file → **20 passed**.
4. **No existing code or test changed:**
   - `git diff main -- tests/integration/test_image_questions.py tests/integration/test_game_flow.py
     tests/integration/scenarios tests/integration/engine tests/unit` must be empty.
   - **Why `tests/unit` can stay untouched (checked, not assumed).** `tests/unit/` contains
     only `test_auth.py` and `test_question_validation.py`. `grep -rn "create_room\|rooms\|game_service"
     tests/unit` finds nothing. The only `db.get` mock is `test_auth.py:42`
     (`mock_db.get = AsyncMock(return_value=mock_user)`), which is for the auth dependency and
     never reaches `game_service.create_room`. `test_question_validation.py` covers question
     schemas and question routes, not rooms. So no unit test calls the code the guard changes,
     and the new `db.get(Game, game_id)` / `game.course_id != course_id` comparison can't break
     one. The empty-diff rule for `tests/unit` holds. If a future unit test does mock
     `create_room`, it must give the mocked `Game` a real `course_id` that matches the request.
     A bare `MagicMock` attribute never equals an int, so the guard would raise.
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

## Goldfish revisions — round 2 (2026-10-05)

The second fresh-session test found these. D, E, F and the minor items were settled by reading
the source, not by assumption.

| Finding | Change |
|---|---|
| A — test 6 didn't pin the guard after `assert_host_can_use_game` (its outsider fails check #1) | Test 7 now has two hosts: `host_multi` (A and B) and `host_a_only` (A). Part 1 step 2: `host_a_only` requests `(course_a, game_b)` → **403, not 409**, before `host_multi`'s 409. **No new test function or parametrized case**, so the counts are unchanged. The "Why this exact ordering" text and test 6's note now say which test pins which check. |
| B — test 7 asserted inside `finally`, and the `finally`'s scope was unclear | One outer `try/finally` around all of test 7, starting before game creation. Every `POST /rooms` that returns 201 records its `session_id` before any assertion. The `finally` deletes the recorded sessions, then the games, each call wrapped on its own, with **no assertions**. The positive control deletes its session explicitly on the success path and then asserts `activeRooms == rooms_before`. The red run reports "expected 409, got 201". |
| C — `completed_session` leaked everything if setup failed before `yield` | Handles initialized to `None` before the `try`, each assigned when its resource is created. Setup and `yield` sit inside one `try/finally`, which conditionally deletes the session (and its Redis state), then the game, then both host users, each wrapped so a failed step never skips the later ones. |
| D — fixture scopes assumed | Checked: `base_url` and `admin_token` (and `docker_stack`) are `scope="session"` (`conftest.py` lines 66, 134, 100). A module-scoped `completed_session` may depend on them, so the design is unchanged. |
| E — byte-for-byte comparison assumed determinism | Checked: the report footer carries `datetime.now()` to the minute (`report_service.py:514, 571`), and both builders read scores with no `ORDER BY`. Test 2's co-host cases now compare **semantic content**: for CSV, the header plus rows keyed by `Player` with float cells; for the report, the `q-stats` texts, the four `stat-value`s and whether each prompt is present, with counts sanity-checked. |
| F — the guard might break mocked unit tests | Checked: no unit test references `create_room`, `/rooms` or `game_service`. The only `db.get` mock is in `test_auth.py`, for the auth dependency. The `tests/unit` empty-diff rule stands, with that justification recorded in Verification 4. |
| Minor — 409 message | Assert the substring `"does not belong to course"`. |
| Minor — import response field | Confirmed `{"game_id": ...}` (`routers/game.py:305`). |
| Minor — helper imports | `from .conftest import _admin_headers, create_course, create_host_user`, matching `test_game_flow.py:21` and `test_image_questions.py:48`. |
| Minor — T7 answer shapes | Cited `scenarios/all_question_types.py` `_correct`, `_wrong`, `_partial` and `_any`, and the `TIERED_TYPES` scenario. |
| Minor — room-limit ordering | Added to "Intentionally excluded coverage", with the reason and how the ordering is checked instead. |

Counts are unchanged: **20 new cases** (19 in commit 1, test 7 added in commit 2), and the full
suite gives **98 passed, 2 skipped** against the 78 / 2 baseline.
