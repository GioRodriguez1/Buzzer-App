# migrations/

Alembic environment and revision history for the MySQL schema. Run `alembic upgrade head` from
`backend/` (`alembic.ini` sets `script_location = app/migrations`). Only Alembic loads this
package; the app never imports it.

## Contents

- `env.py` — async Alembic env (`async_engine_from_config`, `NullPool`). Imports `app.models` so
  `Base.metadata` sees every table, and takes the DB URL from the `DATABASE_URL` environment variable.
- `versions/001_initial_schema.py` (2026-06-03) — creates all nine tables with their FKs, `ondelete`
  rules, ENUMs, unique constraints and DB-level `server_default`s.
- `versions/002_add_answer_data_to_scores.py` (2026-06-06) — adds nullable JSON
  `session_scores.answer_data`.
- `versions/003_float_points.py` (2026-06-07) — `questions.points_value` and
  `session_scores.points_awarded` go from INTEGER to FLOAT.
- `versions/004_add_prompt_image.py` (2026-09-23) — adds nullable JSON `questions.prompt_image`
  (T8: `{data: <base64>, contentType}`, the same embedded-image shape used inside `config` for
  option images and `click_region`'s canvas — see `schemas/CLAUDE.md`).
- `versions/005_add_game_course_id.py` (2026-09-26) — adds `games.course_id` (FK -> `courses.id`,
  `NOT NULL`; T4). Backfill runs in two passes: first, any game whose `GameSession` rows all agree
  on one `course_id` gets that course; everything left over (no sessions ever, or sessions spanning
  more than one course) falls back to a placeholder `Course` row (`name="Legacy / Unassigned"`,
  `semester="N/A"`) the migration creates unconditionally, so the column can always end up `NOT
  NULL` regardless of what data exists when it runs. No `UserCourseAccess` rows are granted on that
  placeholder course — it's reachable by ADMIN only until someone grants a host access to it (or
  reassigns the ambiguous games to their real course). See `t4-ui-restructuring.md`'s "Open
  decisions for Leo," item 1, for the full reasoning and the query used to size the fallback bucket.
- `versions/006_drop_user_game_access.py` (2026-09-26) — drops `user_game_access` (T4): once every
  `Game` has a real `course_id` (005), course-level `UserCourseAccess` HOST role is a strict
  superset of what that per-game grant table did, so it's removed outright rather than kept
  alongside. Downgrade recreates the table exactly as 001 defined it.
- `__init__.py` — empty.

## How it fits in

Mirrors `models/`. `services/bootstrap.py` waits (retries every 5 s) until these migrations have
created the schema before it creates the first admin.

## Gotchas

- **`DATABASE_URL` comes from the process environment**, via `os.environ`, not from `settings` or
  `.env`. Unset means an empty URL and Alembic fails. Under Compose it works because `env_file: .env`
  injects it; from a local venv it must be exported. The comment about converting to a sync pymysql
  URL is stale: no conversion happens and the URL stays `mysql+asyncmy://`.
- **New revisions get random hex ids.** `alembic revision --autogenerate -m ...` names the file
  `<hash>_<slug>.py`; the existing ones are hand-numbered `001`-`006` (current head: `006`). The
  `down_revision` chain makes mixing safe, but pass `--rev-id 007` to keep the numbering.
- **Autogenerate needs the model imported** in `models/__init__.py`, and it does not detect a changed
  ENUM value list. Write that `alter_column` by hand.
- **DB defaults differ from ORM defaults.** 001 set server defaults the models do not declare:
  `questions.points_value` = 1000 (the ORM default is 1.0), `max_players` 150, `time_limit_seconds`
  30, `users.role` USER, `game_sessions.status` LOBBY. Raw SQL inserts get the DB values.
- **003's downgrade is lossy.** It converts FLOAT back to INTEGER, dropping fractional points.
