# routers/

FastAPI HTTP endpoints. `main.py` mounts all four routers under `/api`. Handlers are thin:
validate with a schema, check access, call a service or query the models directly, return. Live
gameplay (answers, host controls, scoring events) is not here — it is `websocket/gateway.py`.

## Contents

- `health.py` — `GET /api/health`, no auth. Runs `SELECT 1` on MySQL and a Redis ping, counts rooms
  and players from Redis, returns `healthy` or `degraded`.
- `auth.py` — `/api/auth`. `POST /login` (username + password; dev-only `netid` path),
  `GET /oauth2-callback` (behind Traefik OAuth2; returns HTML that redirects to the frontend with a
  `temp_token` in the URL fragment; `redirect_to` is allow-listed to `/host/login`, `/player/login`),
  `POST /exchange-temp`, `POST /guest` (join a live room; needs the room in Redis and status LOBBY or
  IN_PROGRESS), `POST /refresh`, `POST /logout`. Rate-limited: `login` 5/15min, `exchange-temp`
  10/min, `guest` 10/15min.
- `game.py` — `/api/game`, host-facing, `require_user` unless noted. `GET /my-courses`, `/my-games`,
  `/my-active-sessions`; `POST /rooms` (-> `game_service.create_room`); `GET /rooms/{code}/ping`
  (public); `GET /rooms/{code}` (any authenticated user, guests included); `DELETE /sessions/{id}`;
  `GET /sessions/{id}/guests`; `POST /sessions/{id}/merge-guest`; `GET /sessions/{id}/export` (CSV).
  Session-scoped routes allow the session's host or an ADMIN. ADMIN sees every course and game;
  USER sees HOST-role courses and games in `user_game_access`.
- `admin.py` — `/api/admin`, every route `require_admin`. Courses (no delete), roster (Canvas CSV
  upload, JSON import, patch), games (+ delete, JSON export/import in `buzzer/game` v1 format),
  questions (CRUD + reorder), local users with per-course HOST/PLAYER and per-game access grants,
  guest merge, session list, session CSV export (Canvas or raw) and HTML report.
- `__init__.py` — empty.

## How it fits in

Sits above `services/`. `admin` calls `auth_service.hash_password`, `roster_service`,
`export_service` and `report_service`; `game` calls `game_service` and `state_service`; `auth`
calls `auth_service` and `state_service.get_room_state`; `health` talks to `database` and
`redis_client` directly. Auth and errors come from `common/`; request and response shapes from
`schemas/`.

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
  import. `config` and `answer_data` are stored as given, and `update_question` skips the structure
  validation that create and import run (see `schemas/CLAUDE.md`).
- **Guest merge exists twice with different rules.** `admin.merge_guest` moves the guest's scores to
  an existing user with that netid, or promotes the guest in place (sets `netid`, role USER).
  `game.merge_guest_for_session` (host) only does the first, 404s if the netid has no user, and
  never checks the guest played in `session_id` — it takes any GUEST user id and moves all of that
  guest's scores. Both take raw `dict` bodies with no schema; missing fields give 409.
- **`/health` `activePlayers` is always 0.** It counts `room:{code}:players`, but players live at
  `session:{id}:players` (see `services/state_service`). `activeRooms` is correct. It also uses
  `KEYS room:*`, which blocks Redis while it scans the keyspace.
- **`oauth2-callback` trusts headers.** Identity comes from `X-Auth-Request-User` /
  `X-Auth-Request-Email`, which are only trustworthy if the request passed Traefik's OAuth2
  middleware (per the route comment). Do not expose this route directly.
- **Refresh tokens are stateless.** `logout` only clears the cookie and `refresh` issues a new pair
  without revoking the old one. The cookie is `httponly`, `samesite=lax`, `secure` outside dev, and
  scoped to path `/api/auth`, so the router assumes the `/api` mount.
- **Error shapes.** `POST /admin/games/import` raises `HTTPException`, giving `{"detail": "..."}`
  rather than `common/`'s `{"error", "message"}`.
- **No pagination, N+1 queries.** `admin.list_sessions` issues about four queries per session over
  every session; `game.my_active_sessions` two per session; `get_room` loads all questions to count
  them.
- **Only `username` uniqueness is pre-checked** in `create_user` / `update_user`. `User.email` is
  also unique, so a duplicate email surfaces as a DB error. `update_user` can set `role` to
  ADMIN or USER with no last-admin guard.
- **`export_session` takes query params** (`format` = `canvas` (default) or anything else for raw,
  `title`, `sis_domain`, `roster_only` default true, `per_question`).
- Handlers import `ForbiddenError`, `ConflictError`, `SessionScore` and `User as UserModel` inside
  function bodies even though sibling names are imported at module top. Style only.
