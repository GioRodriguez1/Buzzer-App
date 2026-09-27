# models/

SQLAlchemy 2.0 ORM models (typed `Mapped[...]`) — the MySQL schema as Python. Eight tables in four
files. This is what Alembic autogenerates from; API/wire shapes live in `schemas/`, not here.

## Contents

- `__init__.py` — re-exports all eight model classes, in FK-dependency order per its header comment.
  Importing this package is what registers every table on `Base.metadata`.
- `user.py` — `User` (`users`): UUID string id; nullable unique `netid`, `email`, `username`;
  nullable `password_hash` and `display_name`; global `role` ADMIN / USER / GUEST (default USER);
  `created_at`, `last_login`.
- `course.py` — `Course` (name, semester); `CourseRoster` (per-course netid / full_name / email,
  `is_active`, unique on `(course_id, netid)`); `UserCourseAccess` (composite PK user+course,
  per-course `role` HOST / PLAYER).
- `game.py` — `Game` (title, description, `max_players` default 150, `course_id` FK ->
  `courses.id` — added migration 005 for T4, `NOT NULL`, backfilled per-game from `GameSession`
  history where unambiguous, else a placeholder course); `Question` (free-form `type` string,
  `grading_type` ACCURACY / COMPLETENESS, `prompt`, nullable JSON `prompt_image`
  (`{data: <base64>, contentType}`, added migration 004 for T8), JSON `config` and `answer_data`,
  `time_limit_seconds` default 30, float `points_value`, `order_index`).
- `session.py` — `GameSession` (UUID id, unique 6-char `room_code`, game, course, nullable host,
  `status` LOBBY / IN_PROGRESS / COMPLETED / ABANDONED, `completed_at`); `SessionScore` (one row
  per answer: float `points_awarded`, `answer_time_ms`, `is_correct`, JSON `answer_data`).

### Foreign keys

11 FK columns across 6 tables. `users` and `courses` are the only roots left with no FK of their
own — `games` gained one (T4). "none" under On delete means no `ondelete` is set, so the DB blocks
the delete while rows still point at it.

| Column | References | On delete | Notes |
|---|---|---|---|
| `course_rosters.course_id` | `courses.id` | CASCADE | |
| `user_course_access.user_id` | `users.id` | CASCADE | part of the composite PK |
| `user_course_access.course_id` | `courses.id` | CASCADE | part of the composite PK |
| `games.course_id` | `courses.id` | none | NOT NULL; added migration 005 for T4 |
| `questions.game_id` | `games.id` | CASCADE | |
| `game_sessions.game_id` | `games.id` | none | NOT NULL |
| `game_sessions.course_id` | `courses.id` | none | NOT NULL |
| `game_sessions.host_user_id` | `users.id` | none | nullable |
| `session_scores.session_id` | `game_sessions.id` | CASCADE | |
| `session_scores.user_id` | `users.id` | none | NOT NULL |
| `session_scores.question_id` | `questions.id` | none | NOT NULL |

So the roster and the access table hang off the roots; `Game` now belongs to a `Course` directly
(T4); `GameSession` ties a `Game`, a `Course` and (optionally) a host `User` together; `SessionScore`
ties a `GameSession`, a `User` and a `Question`.

## How it fits in

The persistence layer under everything else. All seven `services/` files import from it; `routers/`
`admin` and `game` and `websocket/` (`gateway`, `middleware`) import models directly too.
`migrations/env.py` imports `app.models` so autogenerate sees every table. `Base` comes from
`app/database.py`. The database is MySQL 8 (`mysql+asyncmy`).

## Gotchas

- **Mixed id types.** `User.id` and `GameSession.id` are UUID strings (`String(36)`); every other
  table uses autoincrement ints. FKs to users and sessions are `String(36)`.
- **Two role concepts.** `User.role` is global; `UserCourseAccess.role` is per course (HOST /
  PLAYER). As of T4, course-level HOST access is the only game-access model — the earlier
  per-game `UserGameAccess` table (no role, all-or-nothing) was removed (migration 006).
- **Same column name, opposite meaning.** `Question.answer_data` is the secret answer key
  (`answer_points`, `acceptedAnswers`, `editDistance`) and must never reach clients raw —
  `websocket/gateway.py` derives client-safe facts from it. `SessionScore.answer_data` is the
  player's submitted answer (`selectedIndex`, `selectedValue`, `text`); it is nullable and was added
  in migration 002.
- **Deletes are blocked on the session side.** `GameSession.game_id` / `course_id` and
  `SessionScore.user_id` / `question_id` are NOT NULL FKs with no `ondelete` and no ORM cascade, so a
  plain `db.delete()` of a `Game`, `Course`, `Question` or `User` that has sessions or scores fails
  (SQLAlchemy tries to null the FK). `routers/admin.py` works around it for `Game` and `User` by
  bulk-deleting their sessions/scores first; `delete_question` does not. `host_user_id` is nullable,
  so deleting a host just orphans their sessions. Cascades exist only for rosters, access rows, a
  game's questions and a session's scores (`delete-orphan`, mirrored by `ondelete="CASCADE"` in
  migration 001).
- **Uniqueness the DB does not enforce.** `SessionScore` has only an index on
  `(session_id, user_id)` — no unique on `(session_id, user_id, question_id)`, so one answer per
  player per question is a code-level rule. `Question.order_index` has no per-game uniqueness or
  contiguity constraint either.
- **Adding an enum value needs a migration.** `user_role`, `course_role`, `grading_type` and
  `session_status` are MySQL ENUM columns. `Question.type` is a plain string, so question types
  are not constrained by the schema.
- **Points are floats** (`points_value`, `points_awarded`; migration `003_float_points`).
- **Timestamps are timezone-naive.** Every `DateTime` lacks `timezone=True`; `created_at` uses the
  MySQL server's `NOW()`. Python-side defaults (`role="USER"`, UUID ids, `dict` for JSON) only fire
  on ORM inserts, not raw SQL; the DB's own default for `points_value` is 1000, not the ORM's 1.0
  (see `migrations/CLAUDE.md`).
- **New model files** must be imported in `__init__.py` or Alembic autogenerate will not see them.
