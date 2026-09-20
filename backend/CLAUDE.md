# backend/

The Buzzer API server: FastAPI REST plus a Socket.IO gateway, on MySQL and Redis. The code is the
`app/` package (see `app/CLAUDE.md`); this directory holds the build and tooling around it. Dev
commands (Alembic, pytest, ruff, Docker) are in the repo root `CLAUDE.md`.

## Contents

- `app/` — the package: `main.py`, `config.py`, `database.py`, `redis_client.py` and the subpackages
  `common`, `models`, `schemas`, `routers`, `services`, `websocket`, `migrations`.
- `Dockerfile` — `python:3.12-slim` plus `gcc` and `libmysqlclient-dev` (for asyncmy); installs
  `requirements.txt`, copies the source, `EXPOSE 8000`. It sets no `CMD`.
- `requirements.txt` — runtime dependencies plus `pytest`, `pytest-asyncio`, `httpx` and `locust` in
  the same file.
- `alembic.ini` — `script_location = app/migrations`; the DB URL is injected by `migrations/env.py`.
- `scripts/generate_keys.py` — prints a base64-encoded RS256 key pair as `JWT_PRIVATE_KEY=` /
  `JWT_PUBLIC_KEY=` lines to paste into `.env`.

## How it fits in

The server side of the three frontends (host, player, admin): REST under `/api`, Socket.IO under
`/socket.io`. It sits behind Traefik, whose OAuth2 middleware protects `/api/auth/oauth2-callback`
(see `app/routers/CLAUDE.md`). Docker Compose builds it and starts it with
`uvicorn app.main:asgi_app --reload --host 0.0.0.0 --port 8000`, alongside MySQL 8 and Redis.

## Gotchas

- **The entrypoint is `app.main:asgi_app`, not `app.main:app`.** Only `asgi_app` includes Socket.IO.
  The image has no `CMD`, so the start command comes from Compose; the `--reload` one is a
  development command, and the production command is not in this repo.
- **Tests and most scripts are not under `backend/`.** Tests are in the repo-root `tests/`
  (`unit/`, `integration/`); `seed_demo.py`, `simulate_players.py`, `smoke_test_websocket.py` and
  `setup_venv.sh` are in the repo-root `scripts/`. Only `generate_keys.py` lives here.
- **`bcrypt<4.0` is pinned on purpose.** passlib 1.7.x is incompatible with bcrypt 4+ (comment in
  `requirements.txt`); do not "fix" the pin without upgrading passlib. Other dependencies are
  lower-bounded only, and test and load-test packages ship in the runtime image.
- **`Settings` loads `.env` from the current working directory**, while Alembic reads `DATABASE_URL`
  straight from the process environment (see `app/migrations/CLAUDE.md`).
- Keep the JWT keys in `.env`: without them tokens are signed by an ephemeral per-process key and
  every restart logs everyone out.
