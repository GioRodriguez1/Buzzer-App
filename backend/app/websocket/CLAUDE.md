# websocket/

The Socket.IO gateway: all live gameplay traffic between Host and Player clients. HTTP `routers/`
create rooms and sessions; everything after that — joining, questions, answers, timers, results —
runs here.

## Contents

- `gateway.py` — the `socketio.AsyncServer` (`sio`; Redis pub/sub client manager outside
  development, in-memory manager in development) and every handler. Module state: `_sid_ctx` (socket
  id -> `{user_id, role, room_code, session_id}`, set on join), `_timer_tasks` and `_abandon_tasks`
  (asyncio tasks per session), and `_db()`, an auto-commit / auto-rollback DB session.
  - `connect(sid, environ, auth)` — production-only per-IP connection limit through Redis (fail-open,
    bypassed by a matching `stress_key`), then `authenticate_socket`; on success it stores only
    `user_id` in the socket.io session. Returning `False` rejects the connection.
  - `disconnect(sid)` — a player is marked disconnected and the host gets `player_left`. A host who
    drops mid-game locks the running question (saving the time left), the room gets
    `host_disconnected` with an `abandonAt` time, and the 5-minute `_host_abandon_task` starts.
  - `join_room` `{room_code, role}` — HOST (must be the session's host or an ADMIN) or PLAYER (the
    session must be LOBBY or IN_PROGRESS and the user must pass `authorise_player`). Registers the
    socket in its rooms and `_sid_ctx`, tells the host `player_joined`, replies `sync_state`, and
    pushes the open question to a player who joins late. A host join cancels any abandon countdown.
  - `rejoin_room` `{room_code}` — re-establishes membership after a dropped connection, inferring the
    role; re-adds a player whose Redis record is gone; replies `sync_state`.
  - `host_advance` — the game loop: starts the game, ends a question, or moves to the next question
    or `game_over`, depending on `question_phase` (see "The game loop"). Host only.
  - `submit_answer` `{question_id, answer_data, answer_time_ms}` — runs the guards (PLAYER, phase
    QUESTION, not locked, id matches the current question, not already answered, session
    IN_PROGRESS, multi_select shape), then `game_service.record_answer`. The player gets
    `answer_received`; the host gets `answer_status`, and `answer_phase_ended` once everyone has
    answered.
  - `host_lock_question` — toggles the lock; locking stops the countdown and stores the time left,
    unlocking resumes it. Host only.
  - Background tasks: `_question_timer_task` (after the time limit, tells the host
    `answer_phase_ended`, then auto-locks 0.5 s later), `_host_abandon_task` (after 300 s, marks the
    game ABANDONED and sends `game_abandoned`), `_auto_unlock_for_host` (when the host returns,
    unlocks a question the disconnect had locked and restarts its timer).
  - Helpers: `_question_payload` (the client-safe question), `_host_question_payload` (full payload
    for the host's `sync_state`), `_answer_reveal` (correct-answer facts derived from `answer_data`),
    `_emit_error`, `_client_ip`, `_host_room` / `_user_room` (room names).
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
instead of `get_db`.

### What the gateway is

REST creates the room; once clients connect, the gateway is the referee for the whole game. It
tracks three things: who each socket is (`_sid_ctx`, read by every handler, so identity and role
never come from the message: a player cannot submit as someone else, and only a socket that joined
as HOST can advance the game); the game itself (the Redis room JSON plus MySQL sessions and scores,
through the services); and two kinds of timer (in-process asyncio tasks).

### Who hears what

| Socket.IO room | Members | Used for |
|---|---|---|
| `{code}` | host and all players | `new_question`, `question_locked` / `question_unlocked`, `host_disconnected`, `game_abandoned` |
| `{code}:host` | host only | `player_joined`, `player_left`, `answer_status`, `answer_phase_ended`, and the host's `question_results` (distribution chart) and `game_over` (anonymous scores) |
| `user:{id}` | one player's sockets | that player's `question_results` (own points, score, rank) and `game_over` (own summary) |

`answer_received`, `sync_state` and `error` go to a single socket id.

### The game loop (`host_advance`)

Keyed on `question_phase` in the Redis room JSON. There is no separate start event.

```
lobby (phase None)
  | host_advance: start_game, load the question list
  v
QUESTION    new_question to the room, countdown starts
  |         players submit_answer; host may lock / unlock
  | host_advance
  v
RESULTS     host: answer distribution; each player: own points and rank
  | host_advance
  +-- more questions --> back to QUESTION
  +-- none left -------> COMPLETED: game_over (host: anonymous scores; each player: own summary)
```

The game never advances by itself. When everyone has answered, or the timer expires, the host is
only notified (`answer_phase_ended`; on expiry the question also auto-locks 0.5 s later), and the
host still presses advance to show results. Fields the gateway adds to the room JSON:
`question_phase`, `question_index`, `question_ids`, `question_locked`, `timer_remaining_seconds`,
`question_locked_by_disconnect`, `host_sid`, `status`.

### Host disconnects

If the host drops while the game is IN_PROGRESS, the running question is locked with its remaining
time saved, the room gets `host_disconnected` with an `abandonAt` time, and a 5-minute countdown
starts. If the host rejoins first (`join_room` or `rejoin_room`), the countdown is cancelled and
`_auto_unlock_for_host` unlocks the question and restarts its timer with the saved time. If not, the
game is marked ABANDONED and the room's Redis keys are deleted. A host who drops during the lobby
starts no countdown.

### Safety design

The server never trusts the client. `answer_data` is never forwarded to browsers: `_answer_reveal`
derives only correct-answer facts, and only at results time. Personal results go to the player's
own `user:{id}` room, and the host's charts and final scores carry no names.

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
- **What clients may learn about a question.** `_question_payload` sends `gradingType`,
  `promptImage` (T8, alongside `prompt`, which it already sent) and, for fill-in-the-blank,
  `editDistance`. `answer_data` is never forwarded: `_answer_reveal` derives only correct-answer
  facts, and only at results time. Keep it that way.
- **Connection rate limit is production-only and fail-open.** 10 connections per 10 s per IP via
  Redis (`ws_rate:{ip}`), skipped if Redis errors, keyed on the leftmost `X-Forwarded-For` /
  `X-Real-IP` value — spoofable unless the proxy overwrites it. A matching `stress_key` in the auth
  dict bypasses it when `STRESS_TEST_KEY` is set. The JWT is checked only at connect, so an expired
  token does not drop a live socket.
- Errors reach clients as `error {"message": str(exc)}`, i.e. raw exception text. `socket_app` at the
  top of `gateway.py` is unused; `main.py` builds its own wrapper.
