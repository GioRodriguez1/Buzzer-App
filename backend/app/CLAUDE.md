# app/

The backend package: a FastAPI REST API plus a Socket.IO gateway for live gameplay, over MySQL
(durable data) and Redis (live room state). Serve it as `app.main:asgi_app`.

## Contents

Top-level modules:

- `main.py` — builds the app. Runs `configure_logging()` at import; lifespan warms Redis, awaits
  `bootstrap_admin()`, and closes Redis on shutdown; Swagger/ReDoc at `/api/docs` and `/api/redoc`
  only in development; slowapi limiter + middleware; CORS from `CORS_ORIGINS` with credentials;
  `register_exception_handlers`; the four routers under `/api`; and
  `asgi_app = socketio.ASGIApp(gateway.sio, other_asgi_app=app)`.
- `config.py` — `Settings` (pydantic-settings, reads `.env`): `APP_ENV` (default `development`),
  `DATABASE_URL` (`mysql+asyncmy`), `REDIS_URL`, `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY` (base64 PEM),
  `CORS_ORIGINS`, `MAX_ROOMS` (50), `FRONTEND_URL`, `ADMIN_USERNAME` / `ADMIN_PASSWORD`,
  `STRESS_TEST_KEY`. Properties: `is_development`, `is_stress_test_mode`, `cors_origins_list`.
- `database.py` — async engine (`pool_pre_ping`, `pool_recycle=3600`, SQL echo in development),
  `AsyncSessionLocal` (`expire_on_commit=False`), `Base`, and `get_db` (commits after the handler,
  rolls back on an exception).
- `redis_client.py` — lazy singleton `get_redis()` (`decode_responses=True`) and `close_redis()`.

Subpackages (each has its own `CLAUDE.md`):

- `common/` — auth dependencies, error classes and handlers, logging, rate limiter.
- `models/` — SQLAlchemy ORM: nine tables in four files.
- `schemas/` — Pydantic request/response models for the REST API.
- `routers/` — HTTP endpoints: `health`, `auth`, `game` (host-facing), `admin`.
- `services/` — business logic, scoring, Redis game state, imports/exports/report.
- `websocket/` — the Socket.IO gateway (join, questions, answers, timers, results).
- `migrations/` — Alembic environment and the three revisions.

## How it fits in

Dependency direction: `routers/` and `websocket/gateway.py` -> `services/` -> `models/` (and Redis via
`state_service`). `schemas/` shapes the REST edge; `common/` is shared plumbing, and its
`dependencies.py` imports upward into `services/` and `models/`. The frontends (host, player, admin)
use `/api/*` for auth, room setup and admin work, and `/socket.io` for everything during a game.
MySQL is the source of truth for questions, sessions and scores; Redis holds the live room: players,
current question, answered sets and distributions.

## Gotchas

- **`APP_ENV` defaults to `development`, and that is the permissive mode.** Forgetting to set it in
  production leaves on: `POST /api/auth/login` with just a `netid` (returns a temp token for any
  existing netid), disabled HTTP and WebSocket rate limits, `/api/docs`, non-`secure` refresh
  cookies, and the in-memory Socket.IO manager. The repo's only compose file hard-codes
  `APP_ENV=development`, so a production deploy must override it.
- **Assumes a single backend process.** Question timers and the host-abandon countdown are in-process
  dicts (`websocket/`), and JWT keys fall back to per-process ephemeral keys if the env vars are
  missing (`services/`). Multiple workers would break both.
- **Two commit paths.** REST handlers get a session from `get_db` (commit on return); the gateway
  and background tasks use their own `_db()` in `websocket/gateway.py`; `bootstrap.py` opens
  `AsyncSessionLocal` directly.
- **Import-time side effects.** `settings`, the DB engine and logging are all built when their modules
  are imported, so env vars must be set before `app.main` is imported.
- **`CORS_ORIGINS` also gates Socket.IO** (the gateway reuses `settings.cors_origins_list`); the
  default lists only localhost dev ports.
- More specific gotchas are in the child `CLAUDE.md` files — notably the `/health` player count,
  the unwired `restore_from_mysql`, and question-update validation.
