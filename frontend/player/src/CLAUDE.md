# frontend/player/src/

## Purpose

Source root of the **Player app**: the mobile-browser client that students use to join a room and
answer questions. A player enters a room code (or arrives by scanning the host's QR code), picks
an identity (guest, UW NetID, or local account), waits in the lobby, answers each question on
their phone, sees their per-question result and rank, and finally a recap. It is one of three
separate frontends (`host`, `player`, `admin`) under `frontend/`, each with its own `src/`,
`package.json` and Vite config.

## Contents

Files directly in this directory:

| File | What it does |
|---|---|
| `main.tsx` | Entry point (loaded by `../index.html`). Renders `<App />` inside `<StrictMode>` into `#root`. Imports `@fontsource-variable/inter` before `index.css`. Identical to the host's. |
| `App.tsx` | Router. `BrowserRouter` with `basename={import.meta.env.BASE_URL}`. Routes: `/join` → `JoinPage`; `/login` → `LoginPage` (OAuth2 return only); `/name/:code` → `NamePage`; `/game/:code` → `GameLayout` with nested `lobby`, `question`, `feedback`, `results`, `gameover`; anything else redirects to `/join`. There is **no auth wrapper** in this file; the token check lives in `pages/game/GameLayout.tsx`. Defines `PaperThemeToggle` (T9): a fixed top-right `ThemeToggle` on every route except `/game/:code/*` (`useMatch`); there, `GameLayout` renders it inside its wrapper div (paper, like every Player route since T9 R4). |
| `index.css` | `@import '../../shared/theme/tokens.css'` (first line; T9 tokens, page colours, global focus outline), the three Tailwind directives, `box-sizing: border-box`. Unlike the host's, it also sets `-webkit-tap-highlight-color: transparent` and `touch-action: manipulation` on buttons, inputs, selects, textareas and links. |

Subdirectories (each has its own `CLAUDE.md` with per-file detail):

| Directory | What's in it |
|---|---|
| `pages/` | Join flow: `JoinPage`, `NamePage`, `LoginPage`. In-room screens in `game/`: `GameLayout` (owns the socket.io connection and game state, shared through `useGame()`), `LobbyPage`, `QuestionPage`, `FeedbackPage`, `ResultsPage`, `GameOverPage`. |
| `components/` | `ui/` primitives: `Button` (+ `buttonClasses`, no `sm` size), `Card` (+ `CardHeader`, `CardTitle`, `CardContent`), `Input`, `segmented` class helpers, `ThemeToggle`, `TimerBar`. Touch-friendly copies of the host's; the player `TimerBar` has no `initialSeconds`. |
| `lib/` | `api.ts` (`api.get/post` fetch wrapper over `/api` with bearer token) and `utils.ts` (`cn` plus `isTokenExpired`, a client-side JWT `exp` check). |
| `types/` | `game.ts`, described below. It has no `CLAUDE.md` of its own since it is a single file. |

### types/game.ts

TypeScript-only definitions for what the player receives over socket.io. No runtime code.
Imported by `pages/game/GameLayout.tsx` and `pages/game/GameOverPage.tsx`, and, as of T8, also
`pages/game/QuestionPage.tsx` and `pages/game/ResultsPage.tsx` (for the two new image types below).

- **Event payloads:** `SyncStatePayload` (`status` `LOBBY | IN_PROGRESS | COMPLETED | ABANDONED`, `playerCount`, optional `questionLocked`), `PlayerJoinedPayload` (just `playerCount`), `QuestionPayload` (gained `promptImage: ImageValue | null` in T8), `AnswerResultPayload` (`isCorrect`, `pointsAwarded`, `totalScore`, optional `alreadyAnswered`), `PlayerResultsPayload` (`answerReveal`, `yourPoints`, `yourScore`, `yourRank`, `playerCount`), `PlayerGameOverPayload` (`yourFinalScore`, `yourFinalRank`, `playerCount`, `questionSummary`).
- **Supporting types:** `PlayerAnswerReveal` (union on `type`: `multiple_choice`, `true_false`, `fill_in_the_blank`, `completeness`, `multi_select`), `QuestionSummaryItem` (per-question recap including `playerAnswer`, `pointsAwarded`, `maxPoints`, `answerReveal`, and, as of T8, `promptImage`).
- **T8 image types:** `ImageValue` (`{data: <raw base64, never a "data:" URI>, contentType}`, the one shape used for `promptImage`, each `config.options[]` item of type `"image"`, and `click_region`'s `config.image`) and `OptionItem` (`string | {type: "text", value} | {type: "image", data, contentType}` — the plain-string branch exists because a question saved before T8 and never re-edited since still has string options; `config` passes through the socket verbatim, with no server-side migration). `config.imageUrl` (click_region) was removed from the type in T8; it's `config.image` now.
- **`PlayerPhase`:** `'lobby' | 'question' | 'feedback' | 'results' | 'gameover'`, the `phase` value kept in `GameLayout`.

## How it fits in

- **Flow:** `main.tsx` → `App.tsx` → `/join` → `/name/:code` → `/game/:code/lobby` → per question `question` → `feedback` → `results` → … → `gameover` → "Play Again" back to `/join`. Screen changes inside `/game/:code` are driven by socket events handled in `GameLayout`. The OAuth2 detour is `NamePage` → provider → `/login` → `/name/:code`, with the room code held in `sessionStorage`.
- **Dependency direction inside `src/`:** `pages` import from `components`, `lib` and `types`; `components` import from `lib`; `lib` and `types` import nothing local.
- **Host link:** the host's lobby QR code and room panel encode `<origin>/player/join?code=<code>`, which `JoinPage` reads (`?code=`) and auto-submits. See `../../host/src/`.
- **Backend links:** REST via `lib/api` (`/game/rooms/<code>/ping`, `/auth/guest`, `/auth/login`), plus `/api/auth/exchange-temp` and `/api/auth/oauth2-callback` used directly by `LoginPage`/`NamePage`, and socket.io at `/socket.io`.
- **Dev/build config (outside `src/`, read from `../vite.config.ts`):** dev server on port 5174, proxying `/api` and `/socket.io` (with WebSocket support) to `http://localhost:8000`. Production builds use `base: '/player/'`, which is what `import.meta.env.BASE_URL` gives the router `basename`. This confirms the `/player/` assumption noted in `pages/CLAUDE.md`, and answers the `/api`-routing question left open in `lib/CLAUDE.md` for dev (production serving is still not visible from here).
- **`../index.html`** differs from the host's only in the title `Buzzer` (host: `Buzzer — Host`). Like all three apps it has an inline theme bootstrap script in `<head>` that sets `<html data-theme>` before first paint (same logic as `frontend/shared/theme/theme.ts`). T9 removed `maximum-scale=1.0, user-scalable=no` from the viewport, so pinch-zoom works (WCAG 1.4.4).

## Gotchas

- **Auth is client-side only, and enforced late.** There is no route-level guard; `GameLayout` redirects to `/name/<code>` if the token is missing or its `exp` has passed (`isTokenExpired`). That check only reads the token; the server may still reject it. Unlike the host app's `RequireAuth`, `/join` and `/name/:code` are open to anyone.
- **Some game-context values are not read by any child page.** A grep of `pages/` outside `GameLayout.tsx` finds no use of `phase` or `answerResult` from `useGame()`, so the `AnswerResultPayload` data (`isCorrect`, `pointsAwarded`, `totalScore`) is stored but not displayed. `FeedbackPage` is static. Whether that's intentional is unclear. `gameStatus` is used only by `LobbyPage`.
- **`types/game.ts` is a hand-written copy of the wire format,** not generated or validated against the backend. Whether the field names match what the server sends is not checkable from the frontend. It is separate from, and differs from, the host's `types/game.ts`: the player's `SyncStatePayload` has no player list or current question, `PlayerJoinedPayload` carries only `playerCount`, `QuestionPayload` has no `gradingType`, `editDistance` or `startedAt`, and there is no `PlayerLeftPayload` or answer-status payload (`GameLayout` registers no `player_left` or `answer_status` handler). There is no shared types package between the apps.
- **Reconnect mid-game is unresolved in the frontend.** `SyncStatePayload` has no question data, and `GameLayout` doesn't navigate on `sync_state` with `IN_PROGRESS`. See `pages/CLAUDE.md`; it needs confirmation in `backend/app/websocket/`.
- **The `/player/` prefix is hardcoded in `NamePage` and `LoginPage`** (`redirect_to=/player/login`), matching the production `base` above; in dev (`base: '/'`) the app is served at the root, so I have not verified that this redirect works when running the dev server.
- **Pinch-zoom is enabled** (T9). A stray pinch can zoom mid-question; that is the accepted accessible trade-off. `touch-action: manipulation` in `index.css` still removes the double-tap-zoom delay on controls.
