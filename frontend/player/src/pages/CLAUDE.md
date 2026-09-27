# frontend/player/src/pages/

## Purpose

Route-level screens for the Player app (mobile browser). Top-level pages cover joining a room
(enter code, pick identity, OAuth2 return); the `game/` subdirectory holds the screens shown while
in a room. Routes are wired up in `../App.tsx`.

## Contents

| File | What it does |
|---|---|
| `JoinPage.tsx` | `/join`. Room-code entry (6 chars, uppercased). Validates length, then `GET /game/rooms/<code>/ping` via `api`; on success navigates to `/name/<code>`, on any failure shows "Room not found". If the URL has `?code=`, it pre-fills and auto-submits on mount (the QR-scan path; the host's QR encodes `/player/join?code=...`). |
| `NamePage.tsx` | `/name/:code`. Chooses how to enter the room. If `localStorage['token']` is present and not expired (`isTokenExpired` from `../lib/utils`), shows a single "Join Game" button. Otherwise three modes: **guest** (display name + email, `POST /auth/guest` with `room_code`, stores token plus `playerName`/`playerEmail` in `localStorage`), **netid** (link to `/api/auth/oauth2-callback?redirect_to=/player/login`, saving the room code in `sessionStorage['joinRoomCode']` first), and **local** (username/password, `POST /auth/login`). Every successful path navigates to `/game/<code>/lobby`. |
| `LoginPage.tsx` | `/login`. Only a landing page for the OAuth2 return (`?from=oauth2#oauth2_data=...`). Exchanges the temp token at `/api/auth/exchange-temp` (raw `fetch`), stores the access token, reads and clears `sessionStorage['joinRoomCode']`, and navigates to `/name/<code>` (or `/join` if none). Without `?from=oauth2` it immediately redirects to `/join`. |
| `game/` | The in-room screens; see below. |

### game/

| File | What it does |
|---|---|
| `game/GameLayout.tsx` | Parent route element for `/game/:code`. If the token is missing or expired it clears it and redirects to `/name/<code>` (or `/join`). Otherwise opens the socket.io connection, emits `join_room` with `role: 'PLAYER'` on connect, and holds all game state. Exposes it plus `emitAnswer` through context (`useGame()`, exported here). Renders `<Outlet />`, a yellow "Host disconnected" banner when `hostDisconnected`, and a full-screen error with "Back to Join" on socket errors. Navigates between child routes on server events. |
| `game/LobbyPage.tsx` | `/game/:code/lobby`. Room code, spinner, player count, and a status line ("Waiting for host to start…" or, if `gameStatus` is `IN_PROGRESS`, "Waiting for next question…"). |
| `game/QuestionPage.tsx` | `/game/:code/question`. Renders by `currentQuestion.type`: `multiple_choice` (colored option buttons, tap submits), `true_false` (two big buttons), `fill_in_the_blank` (text input, trimmed, `maxLength` from config or 100), `multi_select` (toggle options then Submit), and, as of T7, `numeric_estimate` (`<input type="number" inputMode="decimal">` with no `step`, `config.unit` shown beside it, submitted as `Number(inputValue)`) and `click_region` (`ClickRegionCapture`: a tap places or moves a marker, then Submit sends it; "No image configured for this question." if `config.image` is missing), else "Unsupported question type." **T8:** every branch also renders a `promptBlock` (the question's `prompt` text plus an optional `promptImage`) — before T8 this file never rendered the prompt at all, in any branch, confirmed by reading it; this is new UI, not an addition to something that already existed. `multiple_choice`/`multi_select` option buttons render via `OptionContent` (T8: text, an image with its own `onError` fallback, or — a question saved before T8 and never re-edited — a plain string), and `ClickRegionCapture`'s `src` is now built from `config.image.data`/`contentType` (`toDataUri`) instead of the removed `config.imageUrl`. Shows a `TimerBar` (no `initialSeconds` passed) that pauses when `questionLocked`. Locks input once `submitted` or `questionLocked`. On submit calls `emitAnswer(questionId, answerData, elapsedMs)`, where elapsed is time since the page mounted. Answer payload shapes: `{selectedIndex}`, `{selectedValue}`, `{text}`, `{selectedIndices}`, `{value}` (numeric_estimate), `{x, y}` (click_region, normalized 0–1). |
| `game/FeedbackPage.tsx` | `/game/:code/feedback`. Static "Answer locked in!" screen with a spinner. Reads nothing from context. |
| `game/ResultsPage.tsx` | `/game/:code/results`. Per-question result banner via `outcome()`: "Answer recorded!" for completeness questions, else "Correct!" if the server's `isCorrect` is true, else "Close!" if `yourPoints > 0` (partial credit — the T7 partial band of `click_region`/`numeric_estimate`, or a partial `fill_in_the_blank`/`multi_select` score), else "Incorrect". `describeAnswer` also has `numeric_estimate` (value plus unit) and `click_region` ("tapped near (x, y)") branches. Shows what the player answered (`describeAnswer`, from `lastAnswerData`), accepted answers for fill-in-the-blank, points earned, running total, and rank. `describeAnswer`'s `multiple_choice` branch reads the selected option's label through T8's `optionText` helper — plain text, or a `"📷 image"` placeholder for an image option, since this is a one-line text summary, not a thumbnail render. |
| `game/GameOverPage.tsx` | `/game/:code/gameover`. Final rank, final score, and a per-question recap (`QuestionRow`, `describePlayerAnswer`, `describeCorrectAnswer`) from `gameOver.questionSummary`. "Play Again" removes `localStorage['token']` and navigates to `/join`. `describePlayerAnswer`/`describeCorrectAnswer` also route option labels through the same `optionText` placeholder pattern as `ResultsPage` (T8; duplicated per file, not shared — matches this app's existing convention). |

## How it fits in

- `../App.tsx` maps the routes. Unknown paths redirect to `/join`. Unlike the host app there is no `RequireAuth` wrapper; the token check lives in `game/GameLayout.tsx`.
- Flow: `/join` → `/name/:code` → `/game/:code/lobby` → (per question) `question` → `feedback` → `results` → … → `gameover`. Which page shows is driven by socket events handled in `GameLayout`: `new_question` → question, `answer_received` → feedback, `question_results` → results, `game_over` → gameover, `sync_state` with status `LOBBY` → lobby.
- All `game/` child pages get data and actions only from `useGame()`. Only `GameLayout` touches the socket.
- Imports: `../lib/api` (`JoinPage`, `NamePage`), `../lib/utils` (`isTokenExpired`, in `NamePage` and `GameLayout`), `../components/ui/*` (`Button`, `Input`, `Card*`, `TimerBar`), and `../types/game` for payload types.

## Gotchas

- **`isTokenExpired` and `../lib/utils`** are used here but I haven't read `player/src/lib/`; its behavior is not described in this file. Note that the host's `lib/utils.ts` exports only `cn`, so the two apps' `lib/utils` differ.
- **Reconnect/refresh mid-game.** On `sync_state` with `IN_PROGRESS`, `GameLayout` sets `gameStatus` but does not navigate (its comment says `new_question` or `question_results` will drive routing). The player-side `SyncStatePayload` type has no current-question field, unlike the host's `sync_state` handling. Whether the backend re-sends `new_question` to a rejoining player is not visible from the frontend; it needs a check in `backend/app/websocket/`.
- **`SyncStatePayload.status`** in `types/game.ts` also allows `COMPLETED` and `ABANDONED`, but `GameLayout` handles only `LOBBY` and `IN_PROGRESS` in `sync_state`. (`game_abandoned` is a separate event that navigates to `/join`.)
- **After `game_over`** the socket is disconnected on purpose; a `phaseRef` is used so that later connect/error events are ignored, and the error screen is suppressed when the phase is `gameover`.
- **`answer_received` with `alreadyAnswered` is ignored** (comment: duplicate-submit echo), so no navigation happens for it.
- **`QuestionPage` timing.** `startTimeRef` is set when the component first mounts, so `answerTimeMs` measures from page mount, not from a server timestamp. The `TimerBar` also starts from the full `timeLimitSeconds` with no `initialSeconds`, whereas the host page passes one; whether this is intentional is unclear. Component state (`submitted`, inputs) resets only when the page unmounts; I did not verify the case of a `new_question` arriving while the page is already mounted.
- **`multi_select`** is handled in `QuestionPage` and `GameOverPage`, but `ResultsPage.describeAnswer` has no `multi_select` branch (returns null, so "You answered" is omitted for those questions). `QuestionPayload` (`types/game.ts`) has no `startedAt`, `gradingType`, or `editDistance`, unlike what the host page reads.
- `LoginPage` and `NamePage` hardcode `/api/...` and `/player/login` (assumes the app is served under `/player/`). Both the OAuth effects and `JoinPage`'s auto-submit run once on mount with exhaustive-deps lint disabled.
- Code duplication: `optionLabel` / `String.fromCharCode(65 + i)` appears in `QuestionPage`, `ResultsPage` and `GameOverPage`; the OAuth exchange logic is copy-pasted between the host `LoginPage` and this one.
