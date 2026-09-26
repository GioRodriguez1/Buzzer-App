# frontend/host/src/pages/

## Purpose

Route-level screens for the Host app (the large-screen display). Two top-level pages handle sign-in
and room creation; the `game/` subdirectory holds the screens shown while a game room is running.
Routes are wired up in `../App.tsx`.

## Contents

| File | What it does |
|---|---|
| `LoginPage.tsx` | Host sign-in at `/login`. Primary option is a link to `/api/auth/oauth2-callback?redirect_to=/host/login` ("Sign in with UW NetID"); secondary is a username/password form that POSTs `/auth/login` via `api`. On success stores `access_token` in `localStorage['token']` and navigates to `/home`. Also handles the return from OAuth2 (`?from=oauth2`): reads `oauth2_data` from the URL hash, and POSTs the `temp_token` to `/api/auth/exchange-temp` (raw `fetch`, not `api`) to get the access token. |
| `HomePage.tsx` | `/home`. On mount loads `/game/my-courses`, `/game/my-games`, `/game/my-active-sessions`. Lets the host pick a course and quiz and POST `/game/rooms`, then navigates to `/game/<room_code>/lobby`. Lists active sessions with **Rejoin** (navigates to that room's lobby) and **Delete** (two-step confirm, then `DELETE /game/sessions/<id>`). **Sign Out** removes `localStorage['token']` and goes to `/login`. Auto-selects the course/quiz if only one exists. |
| `game/` | The in-game screens; see below. |

### game/

| File | What it does |
|---|---|
| `game/GameLayout.tsx` | Parent route element for `/game/:code`. Opens the socket.io connection (auth token from `localStorage`), emits `join_room` with `role: 'HOST'` on connect, listens for server events, and keeps all game state. Exposes that state and two emitters through React context; consumers call `useGame()` (exported from this file). Renders `<Outlet />` for the child page plus a fixed bottom-right QR code / room-code panel visible on every game screen. Navigates between child routes when events arrive. If an `error` is set, replaces the whole UI with the error and a "Back to Home" button. |
| `game/LobbyPage.tsx` | `/game/:code/lobby`. Shows quiz title, QR code + join URL (`<origin>/player/join?code=<code>`), large room code, player count, an auto-advance toggle, and a Start Game button (disabled at 0 players) that calls `emitAdvance`. |
| `game/QuestionPage.tsx` | `/game/:code/question`. Shows question number/total, type label, grading type (Participation vs Accuracy), typo allowance for fill-in-the-blank accuracy questions, a `TimerBar`, the prompt (hidden while locked), and answered count. **T8:** the prompt block also renders an optional `promptImage` below the prompt text (this file already rendered the prompt itself, unlike the Player app's — the Verification checklist in `docs/plans/t8-image-support.md` called for it here even though the file wasn't originally in that spec's file table). Buttons: Lock/Unlock (`emitLockQuestion`) and Show Results (`emitAdvance`). If `autoAdvance` is on, calls `emitAdvance` 1.5s after `answerPhaseEnded` becomes true. |
| `game/ResultsPage.tsx` | `/game/:code/results`. Shows the prompt and the answer distribution, one of four renderings by question type: a `WordCloud` for fill-in-the-blank (a local `levenshtein` colors entries green if within `editDistance` of an accepted answer), a numeric histogram for numeric_estimate (as of T7), a tap heatmap for click_region (as of T7; `ClickRegionHeatmap`'s `imageUrl` prop is now a `data:` URI built from `config.image`, not the removed `config.imageUrl`), and an `AnswerBarChart` (built by `buildBars`) for the remaining types (multiple_choice, true_false, multi_select). **T8:** `buildBars`'s bar shape changed from a single `label: string` to `{letter, content: ReactNode}` so an image option can render as a small inline thumbnail (`OptionBarContent`) instead of being squeezed into one string — `true_false` bars just set `letter` and leave `content` null. Button label is "Show Final Results" on the last question, else "Next Question". With `autoAdvance`, counts down from `RESULTS_DISPLAY_SECONDS` (10) and then calls `emitAdvance`. |
| `game/GameOverPage.tsx` | `/game/:code/gameover`. Shows score-distribution histogram (`buildBuckets`/`chooseWidth`, aiming for about 8 buckets), average, high score, player count, a "New Game" button (navigates to `/home`), and a per-question breakdown (`QuestionCard`, `AnswerBar`) from `gameOver.questionSummary`, with type-specific summaries for numeric_estimate (average guess, plus the correct value under ACCURACY) and click_region (full/partial/miss tier counts under ACCURACY, a plain tap count under COMPLETENESS) added in T7. **T8:** `QuestionCard`'s per-option row (already its own JSX node, separate from its bar) renders through a new `OptionDisplay` helper — text, a thumbnail, or a plain string for a question saved before T8 and never re-edited. |

## How it fits in

- `../App.tsx` maps routes to these files. `/home` and `/game/:code` are wrapped in `RequireAuth`, which only checks that `localStorage['token']` exists (it does not validate it). Unknown paths redirect to `/login`.
- Route structure: `/game/:code` renders `GameLayout`, whose `<Outlet />` shows one of `lobby | question | results | gameover`.
- All four child pages get their data and actions only from `useGame()`; none of them opens a socket.
- Pages import UI primitives from `../components/ui/` (`button`, `card`, `input`, `TimerBar`), the HTTP client from `../lib/api`, and event payload types from `../types/game`.

## Gotchas

- Phase and route can be changed by two paths: `GameLayout` calls `navigate(...)` on socket events (`sync_state`, `new_question`, `question_results`, `game_over`), and pages also navigate (`/home`). `sync_state` uses `replace: true` to restore the right screen on (re)connect.
- `sync_state` only navigates for status `LOBBY` or `IN_PROGRESS` with `questionPhase` `QUESTION` or `RESULTS`; no branch handles any other status/phase.
- `autoAdvance` is host-side React state in `GameLayout` (default `false`, not persisted); the auto-advance timers live in `QuestionPage` and `ResultsPage`, not in the server-side code that this directory can see.
- `answer_phase_ended` events whose `questionId` differs from the current question are ignored (a comment in `GameLayout` attributes this to orphaned timer tasks from a previous question).
- `LoginPage` hardcodes `/host/login` as the OAuth redirect and `/api/...` paths, so it assumes the app is served under `/host/` and the API under `/api/`.
- The OAuth effect in `LoginPage` runs once on mount (the ESLint exhaustive-deps rule is disabled for it).
- `GameOverPage` and `ResultsPage` each define their own `optionLabel`, and `QuestionPage`/`GameOverPage` each define their own `typeLabel` map; these are duplicated, not shared. T8's `OptionBarContent` (`ResultsPage`) and `OptionDisplay` (`GameOverPage`) follow the same per-file duplication pattern rather than introducing a new shared component.
- `ResultsPage` uses `as` casts on `answerReveal` in several places; the actual union shape lives in `../types/game`.
