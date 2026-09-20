# websocket/

The Socket.IO gateway: all live gameplay traffic between Host and Player clients. HTTP `routers/`
create rooms and sessions; everything after that — joining, questions, answers, timers, results —
runs here.

## Contents

- `gateway.py` — the `socketio.AsyncServer` (`sio`) and every handler: `connect` / `disconnect`,
  `join_room`, `rejoin_room`, `host_advance`, `submit_answer`, `host_lock_question`. Also the
  background tasks (`_question_timer_task`, `_host_abandon_task`, `_auto_unlock_for_host`) and the
  payload builders (`_question_payload`, `_answer_reveal`). Uses the Redis pub/sub client manager
  outside development, the in-memory manager in development.
- `events.py` — event-name constants, imported as `E`. Client to server: `join_room`, `rejoin_room`,
  `host_advance`, `host_lock_question`, `submit_answer`. Server to room: `new_question`,
  `question_results`, `game_over`, `player_joined`, `player_left`, `host_disconnected`,
  `game_abandoned`, `question_locked`, `question_unlocked`. To one client: `answer_received`,
  `sync_state`, `error`. To host only: `answer_status`, `answer_phase_ended`.
- `middleware.py` — `authenticate_socket(auth, db)`: validates the JWT in the socket.io
  `auth={"token": ...}` dict (same rule as `common/dependencies`: `access` or `temp`), raises
  `ValueError`; `connect` rejects by returning `False`.
- `__init__.py` — empty.

## How it fits in

`main.py` wraps the FastAPI app with `socketio.ASGIApp(gateway.sio, other_asgi_app=app)`, so the
server entrypoint is `app.main:asgi_app`, not `app.main:app`. The gateway calls
`services/game_service` (lifecycle, scoring, leaderboards) and `services/state_service` (all Redis
state), queries `models/` directly for a few things, and uses its own auto-commit `_db()` session
instead of `get_db`. Socket rooms: `{code}` (everyone), `{code}:host` (host only), `user:{id}`
(per-player payloads, so players never see each other's scores).

Game flow lives in `on_host_advance`, keyed on `question_phase` in the Redis room JSON: `None`
(lobby) -> `host_advance` starts the game and emits `new_question` (`QUESTION`) -> `host_advance`
emits `question_results` (`RESULTS`) -> `host_advance` sends the next question, or `game_over`
(`COMPLETED`). There is no separate start event. `host_lock_question` toggles the lock and
pauses/resumes the countdown; on timer expiry the host gets `answer_phase_ended` and the question
auto-locks 0.5 s later. Fields the gateway adds to the room JSON: `question_phase`, `question_index`,
`question_ids`, `question_locked`, `timer_remaining_seconds`, `question_locked_by_disconnect`,
`host_sid`, `status`.

## Gotchas

- **Timers and countdowns live in process memory.** `_sid_ctx`, `_timer_tasks` and `_abandon_tasks`
  are per-process dicts. The Redis manager routes emits across instances but not these tasks, so a
  host who reconnects to a different process cannot cancel the 5-minute abandon countdown, and a
  restart mid-question leaves no timer (the question never auto-locks). Compose runs one uvicorn
  process; keep it that way or add sticky routing.
- **Room-state JSON is read-modify-written with no locking.** The timer task, host handlers and
  `disconnect` each get, mutate and set it, so concurrent handlers can overwrite each other's fields.
- **The answer path is not atomic.** `submit_answer` checks `has_answered`, then `record_answer`
  inserts the score row and only afterwards calls `mark_answered`; the DB has no unique constraint
  on `(session, user, question)`. Concurrent submits from one user can double-score.
- **Time limits are enforced only by the timer task and the host's lock.** `submit_answer` checks
  phase and lock state, not elapsed time. `answer_time_ms` is client-supplied and unvalidated.
  Only `multi_select` answers are shape-checked here, and `on_submit_answer` has no try/except (the
  host handlers do), so an unexpected exception (e.g. a non-int `selectedIndex`) gives the client
  no reply.
- **`allAnswered` counts disconnected players.** Disconnect only flips `is_connected`; players are
  never removed, so `answer_phase_ended` with `allAnswered` fires only when everyone who ever joined
  has answered.
- **Scores come from two places.** `yourScore` / `yourFinalScore` are the Redis running score; ranks
  come from MySQL `get_leaderboard`. `maxPossibleScore` in `game_over` is `int()`-truncated although
  points are floats.
- **Late join and rejoin differ.** `join_room` pushes `new_question` to a late player, with remaining
  time floored at 5 s (the server timer is not extended). `rejoin_room` does not push it, and a
  player's `sync_state.currentQuestion` is the compact Redis record (ids and timing) — only the host
  gets the full question payload. `rejoin_room` skips `authorise_player` when the player is already in
  Redis and does not check session status.
- **What clients may learn about a question.** `_question_payload` sends `gradingType` and, for
  fill-in-the-blank, `editDistance`. `answer_data` is never forwarded: `_answer_reveal` derives only
  correct-answer facts, and only at results time. Keep it that way.
- **Connection rate limit is production-only and fail-open.** 10 connections per 10 s per IP via
  Redis (`ws_rate:{ip}`), skipped if Redis errors, keyed on the leftmost `X-Forwarded-For` /
  `X-Real-IP` value — spoofable unless the proxy overwrites it. A matching `stress_key` in the auth
  dict bypasses it when `STRESS_TEST_KEY` is set. The JWT is checked only at connect, so an expired
  token does not drop a live socket.
- A host disconnecting during the lobby starts no abandon countdown; only `IN_PROGRESS` does. Errors
  reach clients as `error {"message": str(exc)}`, i.e. raw exception text. `socket_app` at the top
  of `gateway.py` is unused; `main.py` builds its own wrapper.
