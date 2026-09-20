# services/

Business logic between the entry points (`routers/`, `websocket/gateway.py`) and storage (MySQL
via `models/`, Redis). Functions take an `AsyncSession` and/or `Redis` as arguments; only
`bootstrap.py` opens its own session.

## Contents

- `auth_service.py` — bcrypt password hashing (passlib, 12 rounds); RS256 JWTs: access (2 h, has a
  `role` claim), refresh (7 d), temp (15 min); `decode_token` raises `JWTError` and does not check
  `token_type` (callers do). User helpers: `get_user_by_id`, `get_user_by_username` (lowercases),
  `get_or_create_user_by_netid`, `create_guest_user`, `authenticate_local`.
- `bootstrap.py` — `bootstrap_admin()`, run from the `main.py` lifespan: creates the first ADMIN
  from `ADMIN_USERNAME` / `ADMIN_PASSWORD` if no admin exists, retrying every 5 s until the schema
  exists.
- `game_service.py` — room and session lifecycle plus scoring. `create_room` (host access checks,
  `MAX_ROOMS` limit, room code, MySQL session + Redis room JSON), `get_session_by_code`,
  `start_game`, `complete_game`, `abandon_game`, `authorise_player` (who may join), `calculate_score`
  (pure), `record_answer`, `get_leaderboard`, and the game-over builders
  `get_player_question_summary` / `get_host_question_summary`.
- `state_service.py` — Redis game state. Key layout is in the file's docstring: `room:{code}` (JSON,
  90-min rolling TTL) and `session:{id}:players | player:{uid} | question | answered:{qid} |
  dist:{qid}`. Also `restore_from_mysql` (see gotchas).
- `roster_service.py` — roster import from a Canvas gradebook CSV (`process_roster_csv`) or from
  pre-mapped JSON rows (`process_roster_rows`).
- `export_service.py` — CSV downloads: `build_session_csv` (raw) and `build_canvas_csv` (Canvas
  gradebook import format).
- `report_service.py` — `build_session_report`: standalone HTML report, aggregate stats only, no
  player names.
- `__init__.py` — empty.

## How it fits in

Called by `routers/` (`admin`: hashing, roster, exports, report; `game`: rooms, exports; `auth`) and
by `websocket/gateway.py` (lifecycle, scoring, leaderboards, all Redis state). Every file reads
`models/`; `game_service` and `roster_service` also import from `schemas/` (`ScoreResult`,
`RosterUploadResult`). Only `game_service` raises `common/` errors. Services `flush()`; the request's
`get_db` (or the gateway's `_db()`) commits, except `start_game` and `complete_game`, which commit
immediately so concurrent handlers in other DB sessions see the new status.

`authorise_player` rules: GUEST and ADMIN always pass; a user with a `netid` must be on the course's
active roster; otherwise a local account needs course access as PLAYER or HOST; else Forbidden.

## Gotchas

- **Scoring has no time bonus.** `calculate_score`: COMPLETENESS gives full points for any non-empty
  answer; ACCURACY reads `answer_points` / `answerPoints` per type (fill-in-the-blank uses
  Levenshtein distance <= `editDistance`; multi_select sums selected points, floored at 0).
  `answer_time_ms` is stored and never used.
- **Answer-key logic is copied in several places.** The reveal (`gateway._answer_reveal`,
  `report_service._answer_reveal`, and inline in both `game_service` summary builders) and the
  answer-distribution keys (`record_answer`, `get_host_question_summary`,
  `report_service._extract_answer_key`) are separate copies, and they have drifted: `record_answer`
  collapses inner whitespace, the host summary only strips. `report_service` also has its own
  `_levenshtein` (game_service uses rapidfuzz) and no `multi_select` badge, chart or distribution.
  Adding or changing a question type means touching all of them.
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
- **The HTML report embeds `q.prompt` unescaped**, trusting the bleach pass on write. Anything that
  writes prompts outside `routers/admin` (e.g. seed scripts) bypasses that.
- **`bootstrap_admin` can block startup.** It loops every 5 s on `ProgrammingError` / `OperationalError`
  with no limit, so the API does not serve until MySQL is reachable and migrated. Once any ADMIN
  exists the env vars are ignored.
- App code writes UTC datetimes (`last_login`, `completed_at`) into naive columns while `created_at`
  uses MySQL `NOW()`; they agree only if the DB server runs in UTC.
