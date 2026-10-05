# routers/

FastAPI HTTP endpoints. `main.py` mounts all four routers under `/api`. Handlers are thin:
validate with a schema, check access, call a service or query the models directly, return. Live
gameplay (answers, host controls, scoring events) is not here — it is `websocket/gateway.py`.

## Contents

- `health.py` — `GET /api/health`, no auth. Runs `SELECT 1` on MySQL and a Redis ping, counts rooms
  and players from Redis, returns `healthy` or `degraded`.
- `auth.py` — `/api/auth`: `POST /login`, `GET /oauth2-callback`, `POST /exchange-temp`,
  `POST /guest`, `POST /refresh`, `POST /logout`. Rate-limited: `login` 5/15min, `exchange-temp`
  10/min, `guest` 10/15min. How they fit together is under "Auth flow" below.
- `game.py` — `/api/game`, host-facing. Every route is `require_user` (signed in, not a guest) unless
  noted. Course- and game-scoped routes use `game_service.assert_host_can_use_course` /
  `assert_host_can_use_game` (ADMIN always passes; a USER needs HOST role on the course — as of T4,
  `assert_host_can_use_game` looks up the game's own `course_id` and delegates to the course check,
  no separate access table). Routes on a single session require that session's host or an ADMIN.
  - `GET /my-courses` — courses the caller can host: all courses for an ADMIN, otherwise only those
    where they have the HOST role. Returns `id`, `name`, `semester`, `role`.
  - `GET /my-sessions` (T4; replaces the old `my-active-sessions`) — the caller's own sessions, any
    status, newest first, with an optional `?status=` filter. Still personally scoped on
    `host_user_id` — an ADMIN sees only rooms they hosted themselves, not everyone's (see
    "Session history: course-shared vs. personally scoped" in `t4-ui-restructuring.md`).
  - `GET/POST /games`, `GET/PUT/DELETE /games/{id}`, `POST /games/import` (T4) — host-scoped game
    CRUD and `buzzer/game` v1 import, mirroring `admin.py`'s equivalents with a different auth
    dependency. Listing is shared visibility: every game in every course the caller HOSTs, not just
    games they personally created. Import takes `course_id` as a form field (the file itself carries
    none) and shares `game_service.import_game_bundle` with `admin.import_game`.
  - `GET/POST /games/{id}/questions`, `PUT/DELETE .../questions/{id}`, `POST .../questions/reorder`,
    `GET /games/{id}/export` (T4) — host-scoped question CRUD/reorder (all six types) and game
    export, sharing the same `game_service` functions as `admin.py`'s equivalents.
  - `GET/POST/PATCH /courses/{id}/roster*` (T4) — host-scoped roster list, JSON-rows import and
    inline patch, mirroring `admin.py`'s roster routes (not the raw Canvas-CSV upload route, which
    has no caller in either frontend and isn't mirrored). A roster entry is looked up by
    `(entry_id, course_id)` together, so an entry from a different course 404s rather than being
    patched through the wrong course's URL.
  - `POST /rooms` — creates a room from `{game_id, course_id}` via `game_service.create_room`: checks
    the caller may host that course and use that game (403 otherwise), returns 409 if the game does
    not belong to that course, enforces `MAX_ROOMS`, then creates the MySQL session (LOBBY) and the
    Redis room. Returns `room_code` and `session_id`.
  - `GET /rooms/{code}/ping` — public, no auth. Looks the code up in Redis and returns `{"status"}` if
    the room is joinable: 404 if unknown or expired, 409 if it has already ended.
  - `GET /rooms/{code}` — session metadata for reconnecting (any signed-in user, guests included):
    session id, status, game title, course, question count. Reads MySQL, so it also works for
    finished sessions.
  - `DELETE /sessions/{id}` — permanently deletes a session and its scores (204): wipes the room's
    Redis keys, then deletes the MySQL row (scores cascade). Works in any status, live sessions
    included.
  - `GET /sessions/{id}/guests` — the GUEST players who have scores in the session (`id`,
    `display_name`, `email`), for post-game reconciliation. Status is not checked, and a guest that
    has been merged no longer appears.
  - `POST /sessions/{id}/merge-guest` — body `{guest_user_id, target_netid}`: moves all of that guest's
    scores onto the real account with that netid and deletes the guest (204). Why it exists: a guest
    joins with only a display name, email and room code, so their account has no netid and the Canvas
    export skips it. The host types the netid here, and that manual step is what credits the student.
    SSO players carry their netid from the university login and need no merge. Nothing links a guest
    to a netid automatically, not even a matching email.
  - `GET /sessions/{id}/export` — downloads the session's scores as a raw CSV (one row per player,
    `Q1..Qn` and `Total`) via `export_service.build_session_csv`. The Canvas format is admin-only.
  - `GET /sessions/{id}/report` (T4; new) — downloads the standalone HTML session report via
    `report_service.build_session_report`, same host-or-admin check as `.../export` above. Mirrors
    `admin.session_report`; before T4 this only existed under `/api/admin`.
- `admin.py` — `/api/admin`, every route `require_admin`. Courses (no delete), roster (Canvas CSV
  upload, JSON import, patch), games (+ delete, JSON export/import in `buzzer/game` v1 format,
  `course_id` required as of T4), questions (CRUD + reorder), local users with per-course
  HOST/PLAYER access, guest merge, session list, session CSV export (Canvas or raw) and HTML report.
  Per-game access grants (`UserGameAccess`) were removed in T4 — course-level HOST access is now the
  only access model.
- `__init__.py` — empty.

## How it fits in

Sits above `services/`. `admin` calls `auth_service.hash_password`, `roster_service`,
`export_service` and `report_service`; `game` calls `game_service`, `state_service` and, as of T4,
`report_service` directly (for `.../sessions/{id}/report`) — `game_service` itself now also wraps
`roster_service` for the host-scoped roster routes; `auth` calls `auth_service` and
`state_service.get_room_state`; `health` talks to `database` and `redis_client` directly. Auth and
errors come from `common/`; request and response shapes from `schemas/`.

### Auth flow (`auth.py`)

Three ways in, all ending the same way: an access token in the JSON body plus a refresh cookie.
Token lifetimes (from `auth_service`): access 2 h, refresh 7 d, temp 15 min. The refresh token lives
in an `httponly` cookie scoped to `/api/auth`; the frontends keep the access token in `localStorage`
and send it as `Authorization: Bearer` (and as the socket.io `auth` token). Nothing sets an
`access_token` cookie.

```
A. Local account (admin, or a username + password host/player)
   POST /login {username, password}                       401 "Invalid credentials"
     -> access token (body) + refresh cookie

B. University SSO (anyone with a netid)
   browser -> Traefik OAuth2 middleware -> identity-provider sign-in
   GET /oauth2-callback        Traefik adds X-Auth-Request-User / -Email headers
     get-or-create User by netid (new users get role USER)
     -> HTML page that redirects to <FRONTEND_URL>/host/login or /player/login
        with  #oauth2_data={"temp_token": ...}  (URL fragment: browsers do not send it to servers)
        (no netid header -> redirects with ?from=oauth2&error=... instead)
   frontend login page reads the fragment
   POST /exchange-temp         Authorization: Bearer <temp token>; must have token_type "temp"
     -> access token (body) + refresh cookie
   Dev only: POST /login {netid} returns the temp token directly, skipping the SSO step
             (401 outside development; if both netid and username/password are sent, netid wins).

C. Guest (no account)
   POST /guest {display_name, email, room_code}
     room must be in Redis with status LOBBY or IN_PROGRESS   404 unknown/expired, 409 ended
     get-or-create GUEST User by email                        409 if the email is a real account
     -> access token (body) + refresh cookie

Staying signed in
   POST /refresh    refresh cookie -> new access token + a new refresh cookie
                    401 if the cookie is missing, invalid, or not a refresh token
   POST /logout     clears the refresh cookie (204)
```

After sign-in every request carries the access token; how it is checked is in `common/CLAUDE.md`.
Nothing marks a temp or refresh token as used, so both can be replayed until they expire (see the
refresh-token gotcha below).

## Gotchas

- **Commits are implicit.** `get_db` commits after the handler returns and rolls back on an
  exception. Create handlers call `db.commit()` explicitly; updates, deletes, access grants and
  guest merges rely on the dependency. A missing `commit()` is not a bug.
- **Admin deletes are destructive.** `delete_game` bulk-deletes the game's sessions and their scores
  first; `delete_user` deletes the user's scores first and refuses ADMIN accounts (409). Neither
  checks for a live session. `delete_question` does no such cleanup, so deleting a question that
  already has scores should hit the FK (inferred from the models, not exercised). There is no
  delete-course endpoint.
- **Only `prompt` is sanitised** (bleach, tags `b i br u`, no attributes) on create, update and
  import. `config` and `answer_data` are stored as given. Question update does *not* skip structure
  validation — despite `schemas/CLAUDE.md` having claimed that for a while, `game_service`'s
  `update_question` (as of T4, shared by both `admin.py`'s and `game.py`'s PUT routes — previously
  this logic lived directly in `admin.py`) merges the incoming body onto the existing row and
  re-runs `QuestionCreate.validate_structure` whenever `type`/`grading_type`/`config`/`answer_data`/
  `prompt_image` changes (see `schemas/CLAUDE.md`'s "Where it runs"). Any field added to that merge
  dict must also be added to the `if (...)` guard above it, or a PUT touching only that field skips
  validation silently — T8's own `prompt_image` addition hit exactly this bug during its Goldfish
  test.
- **Import validates under a Pydantic context flag** (`context={"import": True}`, via
  `QuestionCreate.model_validate`), so `validate_structure`'s `click_region` branch can accept the
  legacy `imageUrl` string (no `image`) from a pre-T8 `sample_games/*.json` file — every other
  caller passes no context and rejects it. Before validating, `game_service.import_game_bundle` (as
  of T4, shared by `admin.import_game` and the host-scoped `game.import_game` — previously this
  logic lived directly in `admin.py`) also runs each question through `_normalize_legacy_options`,
  which rewrites pre-T8 plain-string `multiple_choice`/`multi_select` options into
  `{type: "text", value}` in place; this is a real rewrite (not just a validation bypass) because,
  unlike a missing image, a plain string can't be stored as-is and still be read back correctly by
  the option-shape-aware frontends.
- **Guest merge exists twice with different rules.** `admin.merge_guest` moves the guest's scores to
  an existing user with that netid, or promotes the guest in place (sets `netid`, role USER).
  `game.merge_guest_for_session` (host) only does the first, 404s if the netid has no user, and
  never checks the guest played in `session_id` — it takes any GUEST user id and moves all of that
  guest's scores. Both take raw `dict` bodies with no schema; missing fields give 409.
- **A guest's email can collide with a later SSO sign-in.** `create_guest_user` refuses an email that
  already belongs to a real account, but `get_or_create_user_by_netid` (used by `oauth2-callback`)
  does not check the other way round. `User.email` is unique, so a student's first SSO sign-in whose
  university email equals an existing guest's email should fail on insert, surfacing as a 500 from
  the callback. Inferred from the code, not exercised.
- **`/health` `activePlayers` is always 0.** It counts `room:{code}:players`, but players live at
  `session:{id}:players` (see `services/state_service`). `activeRooms` is correct. It also uses
  `KEYS room:*`, which blocks Redis while it scans the keyspace.
- **`oauth2-callback` trusts headers.** Identity comes from `X-Auth-Request-User` /
  `X-Auth-Request-Email`, which are only trustworthy if the request passed Traefik's OAuth2
  middleware (per the route comment). Do not expose this route directly.
- **Refresh tokens are stateless.** `logout` only clears the cookie and `refresh` issues a new pair
  without revoking the old one. The cookie is `httponly`, `samesite=lax`, `secure` outside dev, and
  scoped to path `/api/auth`, so the router assumes the `/api` mount.
- **Error shapes.** `POST /admin/games/import` and, as of T4, `POST /game/games/import` and both
  routers' question-update validation failures all raise `HTTPException`, giving `{"detail": "..."}`
  rather than `common/`'s `{"error", "message"}` — they translate a `ValueError` from the shared
  `game_service` function into that shape in each router.
- **No pagination, N+1 queries.** `admin.list_sessions` issues about four queries per session over
  every session; `game.my_sessions` (T4; was `my_active_sessions`) two per session; `get_room` loads
  all questions to count them.
- **`delete_game`'s session/score cleanup is duplicated, not shared.** Unlike question CRUD, roster
  and import (all factored into `game_service` in T4 so both routers call one function),
  `admin.delete_game` and `game.delete_game` each have their own copy of the same bulk-delete-before-
  delete workaround (`game_sessions.game_id` is `NOT NULL`, so the default cascade would fail). A fix
  to one won't reach the other.
- **Only `username` uniqueness is pre-checked** in `create_user` / `update_user`. `User.email` is
  also unique, so a duplicate email surfaces as a DB error. `update_user` can set `role` to
  ADMIN or USER with no last-admin guard.
- **`export_session` takes query params** (`format` = `canvas` (default) or anything else for raw,
  `title`, `sis_domain`, `roster_only` default true, `per_question`).
- Handlers import `ForbiddenError`, `ConflictError`, `SessionScore` and `User as UserModel` inside
  function bodies even though sibling names are imported at module top. Style only.
