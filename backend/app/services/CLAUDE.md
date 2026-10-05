# services/

Business logic between the entry points (`routers/`, `websocket/gateway.py`) and storage (MySQL
via `models/`, Redis). Functions take an `AsyncSession` and/or `Redis` as arguments; only
`bootstrap.py` opens its own session.

## Contents

- `auth_service.py` — passwords, JWTs and user lookup/creation. Used by `routers/auth`,
  `common/dependencies`, `websocket/middleware` and `bootstrap`.
  - `hash_password` / `verify_password` — bcrypt through passlib (12 rounds).
  - `create_access_token(user_id, role)` (2 h, carries a `role` claim), `create_refresh_token` (7 d),
    `create_temp_token` (15 min) — RS256 JWTs with `sub`, `token_type`, `iat` and `exp`. The signing
    key is `JWT_PRIVATE_KEY` (base64 PEM), or an ephemeral in-memory key if it is unset.
  - `decode_token(token)` — verifies signature and expiry, raises `JWTError` on failure. It does not
    check `token_type`; callers do.
  - `get_user_by_id`, `get_user_by_username` (lowercases the name) — plain lookups.
  - `get_or_create_user_by_netid(db, netid, email)` — finds the user by netid and bumps `last_login`,
    or creates a new USER. Used by the SSO callback and the dev netid login.
  - `create_guest_user(db, display_name, email)` — creates a GUEST keyed on the lowercased email; an
    existing GUEST with that email is reused (display name updated); an email that belongs to a
    non-guest raises `ValueError`.
  - `authenticate_local(db, username, password)` — returns the `User` on a correct password (and bumps
    `last_login`), otherwise `None`.
- `bootstrap.py` — first-admin creation at startup.
  - `bootstrap_admin()` — called from the `main.py` lifespan. Does nothing unless `ADMIN_USERNAME` and
    `ADMIN_PASSWORD` are set; otherwise creates an ADMIN (username lowercased, display name "Admin")
    if none exists yet, retrying every 5 s while the schema is missing or the DB is unreachable.
- `game_service.py` — room and session lifecycle, who may host or join, scoring, the game-over
  summaries, and, as of T4, the shared implementation behind almost every game/question/roster/
  import route in both `routers/admin` and `routers/game` — both routers call the same functions
  here with a different auth dependency, rather than each implementing the access check (see
  `routers/CLAUDE.md`). Called directly by both of those routers, and by `websocket/gateway.py` for
  everything during a live game.
  - `generate_room_code(redis)` — a 6-char code from an unambiguous alphabet (no 0/O/1/I/L), up to 5
    tries against Redis before giving up with a 409.
  - `score_tiered_distance(...)` / `bucket_click_region(x, y, tier, grid=0.05)` — shared scoring and
    distribution-bucketing for the two T7 question types, `click_region` and `numeric_estimate`: full
    credit within one tolerance/radius, partial credit (at `partialCreditRatio`) within a second,
    wider one, zero beyond it. `bucket_click_region` snaps a click to a coarse grid cell (default
    5%) so the host's results heatmap has a manageable number of buckets instead of one per exact
    pixel.
  - `assert_host_can_use_course` / `assert_host_can_use_game` — ADMIN passes if the course/game
    exists (404 otherwise); a USER needs HOST role on the course (403 otherwise). As of T4,
    `assert_host_can_use_game` has no access table of its own: it looks up the game's own
    `course_id` and delegates to `assert_host_can_use_course`, so course-level HOST access is the
    only access model (it used to check a separate `user_game_access` row directly; that table and
    the whole per-game grant concept were removed).
  - `import_game_bundle(db, user, raw, course_id)` (T4) — parses and validates a `buzzer/game` v1
    JSON bundle and creates the `Game` (under `course_id`) and its `Question`s; checks the caller may
    use `course_id` itself (so this is the one call both `admin.import_game` and the host-scoped
    `game.import_game` need). Raises `ValueError` with a user-facing message on any parse/validation
    failure; each router translates that into its own `HTTPException`. Contains
    `_normalize_legacy_options` (rewrites pre-T8 plain-string `multiple_choice`/`multi_select`
    options into `{type: "text", value}` before validating) and the module-level
    `_SUPPORTED_IMPORT_VERSION` / `_PROMPT_TAGS` constants.
  - `list_questions` / `create_question` / `update_question` / `delete_question` /
    `reorder_questions` / `export_game_bundle` (T4) — question CRUD, reorder and `buzzer/game`
    export, shared by `admin.py`'s and `game.py`'s equivalents. `update_question` is where the
    merge-onto-existing-row + re-run-`QuestionCreate.validate_structure` logic lives (see
    `routers/CLAUDE.md`'s "Only prompt is sanitised" gotcha for the exact trigger conditions).
  - `list_roster` / `import_roster_rows` / `patch_roster_entry` (T4) — course-based-access wrappers
    around `roster_service`'s pure row-processing functions, shared by `admin.py`'s and `game.py`'s
    roster routes. The raw Canvas-CSV upload path (`admin.upload_roster` /
    `roster_service.process_roster_csv`) has no host-scoped mirror — no frontend calls it.
  - `create_room(db, redis, host, game_id, course_id, max_rooms)` — runs both access checks
    (`assert_host_can_use_course`, then `assert_host_can_use_game`), then rejects a game whose
    `course_id` differs from the requested one (`ConflictError`, 409, "Game X does not belong to
    course Y"). That guard sits after both access checks, so a caller without access gets 403 rather
    than learning the game's course, and before the room limit and any Redis or MySQL write, so a
    rejected request leaves nothing behind. Then it enforces the concurrent-room limit and creates
    the `GameSession` (LOBBY) and the Redis room JSON.
  - `get_session_by_code(db, redis, code)` — returns `(session, redis_state | None)`: the session
    comes from MySQL (404 if the code is unknown), the state from Redis (`None` once expired).
  - `start_game` — LOBBY to IN_PROGRESS (409 from any other state, or with no questions), commits at
    once, updates Redis, returns the ordered questions. `complete_game` — sets COMPLETED and
    `completed_at`, commits at once. `abandon_game` — sets ABANDONED and `completed_at`, then deletes
    the session's Redis keys. Unlike `complete_game`, `abandon_game` does not commit itself — its two
    real callers (the gateway's abandon-countdown task, wrapped in its auto-commit `_db()`) get that
    for free; a caller using a plain `AsyncSessionLocal()` session directly must commit explicitly.
  - `authorise_player(db, user, session)` — decides whether a user may join and returns the display
    name to show (rules below).
  - `calculate_score(question, answer_data)` — pure function returning
    `ScoreResult(points_awarded, is_correct)` for one answer.
  - `record_answer(...)` — scores an answer, inserts the `SessionScore` row, adds the points to the
    player's Redis score, marks the player as answered and bumps the answer-distribution counters.
  - `get_leaderboard(db, session_id)` — `[{user_id, score}]`, highest first, summed from MySQL (only
    players with at least one score row).
  - `get_player_question_summary` / `get_host_question_summary` — per-question breakdowns for the two
    `game_over` payloads: a player's own answer, points and time; and, for the host, the answer
    reveal, answer distribution, answered/correct counts and average time. Both also carry
    `promptImage` (T8) alongside `prompt`, which they already carried.
- `state_service.py` — every Redis read and write for live game state, and the owner of the key
  formats (though `game_service` and `routers/health` also build `room:` keys themselves). Layout,
  from the file's docstring: `room:{code}` (JSON, 90-min rolling TTL) and
  `session:{id}:players | player:{uid} | question | answered:{qid} | dist:{qid}`.
  - Room: `set_room_state`, `get_room_state`, `refresh_room_ttl` (called on socket activity),
    `delete_room_state` (removes the room key and all of a session's keys).
  - Players: `add_player`, `get_player`, `get_all_players` (highest score first), `get_player_count`,
    `update_player_score` (adds a delta), `set_player_connected`, `remove_player` (unused).
  - Current question: `set_current_question` (id, start time, limit, number, total) and
    `get_current_question`.
  - Answers: `mark_answered`, `has_answered`, `get_answered_count`, `increment_answer_dist`,
    `get_answer_dist`, `all_players_answered`.
  - `restore_from_mysql` — unused recovery helper (see "Why two stores" and Gotchas).
- `roster_service.py` — course roster import. `process_roster_csv` is called by `routers/admin`
  directly (the raw Canvas-CSV upload route, no host-scoped mirror); `process_roster_rows` is
  called by `game_service.import_roster_rows` (T4), shared by both `admin.py`'s and `game.py`'s
  roster-import routes (`list_roster` and `patch_roster_entry` query `CourseRoster` directly and
  don't go through this file). Both functions return a `RosterUploadResult` (`imported`, `updated`,
  `deactivated`, `errors`) and follow the same rule: upsert on `(course_id, netid)`, then deactivate
  everyone else (max 1000 rows).
  - `process_roster_csv(db, course_id, bytes)` — reads a Canvas gradebook export: needs the `Student`
    ("Last, First") and `SIS Login ID` ("NETID@WISC.EDU") columns, skips the "Points Possible" row,
    takes the netid from before the `@`, and stores the given name(s) title-cased.
  - `process_roster_rows(db, course_id, rows)` — the same upsert for rows already mapped to
    `netid` / `full_name` / `email` by the frontend's column-mapping step.
- `export_service.py` — CSV downloads; both functions return `(filename, bytes)` and raise
  `ValueError` for an unknown session.
  - `build_session_csv(db, session_id)` — raw scores: `Player, Q1..Qn, Total`, one row per player with
    a score. Used by both the host and the admin export.
  - `build_canvas_csv(db, session_id, ...)` — Canvas gradebook import format: `Student, ID, SIS User
    ID, SIS Login ID, Section`, then one score column (titled `assignment_title`, default "Quiz
    Score") or, with `per_question`, one per question, plus a "Points Possible" row. Uses the roster
    name when the netid is on the roster and `netid@sis_domain` as the login, and skips players
    without a netid when `roster_only` is true. Admin route only.
- `report_service.py` — `build_session_report(db, session_id)` returns `(filename, html_bytes)`: a
  self-contained HTML page with aggregate stats only, no names or individual scores. Called by
  `routers/admin` and, as of T4, `routers/game` directly (`GET /game/sessions/{id}/report`, a new
  host-scoped mirror — this report had no host-facing route before T4).
  - Shows the game, course, date, player count and max points; a card per question (type and grading
    badges, time and points, prompt, an answered/correct summary); and a score histogram with the
    average, high and maximum score.
  - Charts: a bar chart for multiple_choice / true_false, a word cloud for fill_in_the_blank, none for
    multi_select, click_region or numeric_estimate — the type-badge map and chart dispatch here were
    not updated for T7's two new types (see Gotchas), unlike the Host app's live results screen,
    which does render a heatmap and a histogram for them. Answer distributions are rebuilt from
    `session_scores.answer_data`, because Redis may have expired. The multiple_choice bar chart's
    option labels (`_render_option_label`, T8) do handle the new `{type: "text"/"image", ...}`
    option shape — an image option renders as a small inline `<img>` (a `data:` URI built from
    `data`/`contentType`) rather than crashing or printing a Python dict repr — but this report still
    shows neither `prompt_image` nor any image for the three chart-less types, which stays an
    accepted gap, not something T8 was asked to fix.
- `__init__.py` — empty.

## How it fits in

Called by `routers/` — `admin`: hashing, roster (CSV upload only), export, report, and, as of T4,
nearly everything else via `game_service` (games, questions, roster import/patch); `game`: rooms,
export, report, and the same `game_service` game/question/roster/import functions `admin` uses;
`auth`: `auth_service`. Also called by `websocket/gateway.py` (lifecycle, scoring, leaderboards, all
Redis state). Every file reads `models/`; `game_service` and `roster_service` also import from
`schemas/` (`ScoreResult`, `RosterUploadResult`, and, as of T4, `GameCreate`/`QuestionCreate`/
`QuestionUpdate`/`RosterEntryPatch` from `schemas/admin`). Only `game_service` raises `common/`
errors. Services `flush()`; the request's `get_db` (or the gateway's `_db()`) commits, except
`start_game` and `complete_game`, which commit immediately so concurrent handlers in other DB
sessions see the new status (`abandon_game` does not commit itself either, but relies on its
caller's wrapper rather than needing an immediate commit for concurrency — see the gotcha below).

`authorise_player` rules: GUEST and ADMIN always pass; a user with a `netid` must be on the course's
active roster; otherwise a local account needs course access as PLAYER or HOST; else Forbidden.

### Why two stores (MySQL and Redis)

MySQL is the record; Redis is a disposable working set for the game in progress.

| | MySQL | Redis (`state_service`) |
|---|---|---|
| Holds | users, courses, games, questions, sessions, one `session_scores` row per answer | room phase / lock / question list, players and connection flags, the current question, who has answered, answer counts |
| Good at | permanent records, joins and sums (leaderboard, Canvas export, report), FK integrity | fast in-memory sets, counters and hashes read on every socket event; auto-expiry (`room:{code}` after 90 min idle) |
| Lifetime | permanent | meant to be rebuildable; lost if evicted or flushed |

Redis is needed anyway for the Socket.IO pub/sub manager (production) and the WebSocket rate limiter.
To keep Redis disposable, `record_answer` writes every answer to MySQL immediately, and
`restore_from_mysql` was meant to rebuild a session from it: it sums each player's points, finds the
last question with any score row, and returns the next question to resume on. It is not wired in
(see Gotchas), and it would not restore player names, the room JSON or the answered sets.

The price is two sources of truth: the room status lives in both (`GameSession.status` and the room
JSON's `status`, updated in separate steps), scores exist as a Redis running total and as MySQL
sums, and Redis keys can be evicted while `session:{id}:*` keys never expire. The project's own
reasons (`README.md`, `docs/realtime.md`) are low-latency reads and state that is ephemeral and
per-room. The real pressure is the answer burst: one answer costs about a dozen Redis calls, a room
of up to `max_players` answers in a short window, and everyone bumps the same few counters. That is
cheap in Redis; in MySQL it would be a burst of small queries on an engine with the default
connection pool (`database.py` sets no `pool_size`), plus row-lock contention if the counters were
SQL rows. A MySQL-only design is feasible, since the answered set, counts and distribution are
derivable from `session_scores`, and it would remove the sync problems above, but it would need pool
tuning and a small per-session state row.

## Gotchas

- **Scoring has no time bonus.** `calculate_score`: COMPLETENESS gives full points for any non-empty
  answer; ACCURACY reads `answer_points` / `answerPoints` per type (fill-in-the-blank uses
  Levenshtein distance <= `editDistance`; multi_select sums selected points, floored at 0;
  click_region and numeric_estimate use the shared `score_tiered_distance` full/partial/zero rule).
  `answer_time_ms` is stored and never used.
- **Answer-key logic is copied in several places.** The reveal (`gateway._answer_reveal`,
  `report_service._answer_reveal`, and inline in both `game_service` summary builders) and the
  answer-distribution keys (`record_answer`, `get_host_question_summary`,
  `report_service._extract_answer_key`) are separate copies, and they have drifted: `record_answer`
  collapses inner whitespace, the host summary only strips. `report_service` also has its own
  `_levenshtein` (game_service uses rapidfuzz) and, as of T7, still no `multi_select`, `click_region`
  or `numeric_estimate` badge, chart or distribution — it was not updated when those types were
  added (`gateway.py` and `game_service.py` were). Adding or changing a question type means touching
  all of them.
- **Redis holds live state, and the MySQL fallback is not wired up.** `restore_from_mysql` has no
  callers and only returns a dict — it writes nothing to Redis. Compose runs Redis with
  `allkeys-lru` at 512 MB, and only `room:{code}` has a TTL: `session:{id}:*` keys never expire and
  are deleted only by `abandon_game` or the host's session delete, so they linger after a normal
  game over until evicted. The one recovery path is the gateway's `rejoin_room`, which re-adds a
  player whose Redis record is gone.
- **Two score sources.** Redis `score` (annotated `int`, although points are floats) drives
  `yourScore`; MySQL sums drive `get_leaderboard` and ranks. They diverge if Redis state is lost.
- **Player counts include disconnected players.** `remove_player` has no callers, so
  `get_player_count` and `all_players_answered` count everyone who ever joined.
- **Roster import is a full sync.** Both `process_roster_*` upsert on `(course_id, netid)` and then
  deactivate every other active entry in the course, so a partial file deactivates the rest. Hitting
  `MAX_ROWS` (1000) breaks out of the loop but the deactivate step still runs, deactivating existing
  rows past the cutoff. The CSV path stores only given names in `full_name` (`Last, First` becomes
  `First`, title-cased). The two functions duplicate ~40 lines and do not commit.
- **`create_room` limits are soft.** The room code is checked only against Redis, while
  `room_code` stays unique in MySQL forever; `MAX_ROOMS` is enforced with `KEYS room:*` plus a `GET`
  per key, not atomically, so concurrent creates can overshoot.
- **`complete_game`'s comment is stale.** It says Redis state is kept 10 more minutes; nothing sets
  that. The gateway writes `status: COMPLETED` into the room JSON, which keeps the 90-min TTL.
- **`abandon_game` doesn't commit itself.** Unlike `start_game`/`complete_game`, it only `flush()`es.
  Its real callers (the gateway's `_host_abandon_task`, wrapped in `gateway._db()`'s auto-commit
  context manager) get the commit for free; calling it against a plain `AsyncSessionLocal()` session
  directly — e.g. from a one-off script — silently loses the status change unless the caller commits
  explicitly. Found while testing T4's `my-sessions` route, which needed a genuinely `ABANDONED`
  session to verify against.
- **Guests are identified by an unverified email.** `create_guest_user` lowercases it; the same email
  returns the same GUEST user and overwrites its display name. An email belonging to a non-GUEST
  raises `ValueError` (the router maps it to 409).
- **JWT keys can silently fall back.** If `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY` are unset or fail to
  base64-decode, `auth_service` generates an ephemeral in-memory keypair per process (one warning
  log). Tokens die on restart, and separate worker processes would reject each other's tokens.
  `requirements.txt` pins `bcrypt<4.0` for passlib compatibility.
- **Exports are not formula-safe.** CSV cells are written raw, and guests choose their own display
  name, which the raw session export includes (the Canvas export drops players without a netid by
  default). Both builders raise `ValueError`, not a `common/` error; routers check existence first.
- **The HTML report embeds `q.prompt` unescaped**, trusting the bleach pass on write. That pass
  lives in `game_service.create_question`/`update_question` (T4; previously inline in
  `routers/admin`) — anything that writes prompts through neither of those (e.g. seed scripts,
  direct DB access) bypasses it.
- **`bootstrap_admin` can block startup.** It loops every 5 s on `ProgrammingError` / `OperationalError`
  with no limit, so the API does not serve until MySQL is reachable and migrated. Once any ADMIN
  exists the env vars are ignored.
- App code writes UTC datetimes (`last_login`, `completed_at`) into naive columns while `created_at`
  uses MySQL `NOW()`; they agree only if the DB server runs in UTC.
