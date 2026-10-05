# frontend/host/src/

## Purpose

Source root of the **Host app**: the large-screen display a teacher shows while running a quiz. A
host signs in, creates a room from a course and quiz, shows the QR code and room code so players
can join, and then steps through the questions (lobby, question, results, game over) while
watching live answer counts. As of T4, the same app also lets a host manage games and their
questions, and a course roster, directly — capabilities that used to require the Admin app. It is
one of three separate frontends (`host`, `player`, `admin`) under `frontend/`, each with its own
`src/`, `package.json` and Vite config.

## Contents

Files directly in this directory:

| File | What it does |
|---|---|
| `main.tsx` | Entry point (loaded by `../index.html`). Renders `<App />` inside `<StrictMode>` into the `#root` element. Imports `@fontsource-variable/inter` (self-hosted Inter) before `index.css`. |
| `App.tsx` | Router. `BrowserRouter` with `basename={import.meta.env.BASE_URL}`. Routes: `/login` → `LoginPage`; `/home` → `HomePage`; `/games` → `GamesPage` (T4); `/games/:gameId/questions` → `QuestionEditorPage` (T4); `/courses/:courseId/roster` → `RosterPage` (T4); `/game/:code` → `GameLayout` with nested `lobby`, `question`, `results`, `gameover`; anything else redirects to `/login`. All of the above except `/login` are wrapped in a local `RequireAuth`, which only checks that `localStorage['token']` exists and otherwise redirects to `/login`. Also defines `PaperThemeToggle` (T9), rendered beside `<Routes>` inside the router: it shows a fixed top-right `ThemeToggle` on every route except `/game/:code/*` (`useMatch`), where `GameLayout` renders the toggle inside its corner panel instead. |
| `index.css` | `@import '../../shared/theme/tokens.css'` (first line; the T9 colour tokens, page background/text, global focus outline), then the three Tailwind directives and `box-sizing: border-box`. No colour literals here. |

Subdirectories (each has its own `CLAUDE.md` with per-file detail):

| Directory | What's in it |
|---|---|
| `pages/` | Route screens: `LoginPage`, `HomePage`, `GamesPage`/`QuestionEditorPage`/`RosterPage` (T4, copied from Admin and repointed), and `game/` (`GameLayout` plus `LobbyPage`, `QuestionPage`, `ResultsPage`, `GameOverPage`). `GameLayout` owns the socket.io connection and all live game state and shares it with the four game pages through `useGame()`. |
| `components/` | `ui/` primitives: `Button` (+ `buttonClasses`), `Card` (+ `CardHeader`, `CardTitle`, `CardContent`), `Input`, `Select`, `Textarea`, `Badge`, `segmented` class helpers, `ThemeToggle`, `TimerBar`. |
| `lib/` | `api.ts` (`api.get/post/put/patch/delete/postForm/download` fetch wrapper over `/api` with bearer token — gained `put`/`patch`/`postForm`/`download` in T4, previously just `get/post/delete`) and `utils.ts` (`cn` class-name helper). |
| `types/` | `game.ts`, described below. It has no `CLAUDE.md` of its own since it is a single file. |

### types/game.ts

TypeScript-only definitions for the data the host exchanges with the server over socket.io. No runtime code.

- **Event payloads:** `SyncStatePayload` (status `LOBBY | IN_PROGRESS | COMPLETED | ABANDONED`, player list and count, optional `questionPhase`, `currentQuestion`, `questionLocked`, `timerRemainingSeconds`), `PlayerJoinedPayload`, `PlayerLeftPayload`, `QuestionPayload` (gained `promptImage: ImageValue | null` in T8), `AnswerStatusPayload`, `AnswerPhaseEndedPayload`, `HostResultsPayload`, `HostGameOverPayload`.
- **Supporting types:** `PlayerInfo`, `AnswerReveal` (discriminated union on `type`: `multiple_choice`, `true_false`, `fill_in_the_blank`, `completeness`, `multi_select`, and, as of T7, `numeric_estimate` and `click_region`, plus a final `Record<string, never>` empty-object member), `HostQuestionSummaryItem` (gained `promptImage` in T8), `LeaderboardEntry`.
- **T8 image types:** `ImageValue` (`{data: <raw base64, never a "data:" URI>, contentType}`) and
  `OptionItem` (`string | {type: "text", value} | {type: "image", data, contentType}` — the plain-
  string branch is a question saved before T8 and never re-edited since; `config` passes through
  the socket verbatim, no server-side migration). `config.options` is now `OptionItem[]`, and
  `config.imageUrl` (click_region) was replaced by `config.image: ImageValue`.
- **`HostPhase`:** `'lobby' | 'question' | 'results' | 'gameover'`, which is the `phase` value kept in `GameLayout`.
- A comment on `QuestionPayload.startedAt` says it is "only present in sync_state reconnect payloads"; `QuestionPage` uses it to compute the remaining time.

## How it fits in

- **Flow:** `main.tsx` → `App.tsx` → `LoginPage` → `HomePage` (create or rejoin a room) → `/game/<code>/lobby` → question / results for each question → `gameover` → back to `/home`. In-game screen changes are driven by socket events handled in `pages/game/GameLayout.tsx`.
- **Dependency direction inside `src/`:** `pages` import from `components`, `lib` and `types`; `components` import from `lib`; `lib` and `types` import nothing local.
- **Player link:** the lobby QR code and the panel in `GameLayout` encode `<origin>/player/join?code=<code>`, which should correspond to the Player app's `/join` route (the `/player/` prefix is assumed from the hardcoded URLs; I have not read the player's Vite config). See `../../player/src/`.
- **Backend links:** REST via `lib/api` (paths under `/api`: `/auth/login`, `/game/my-courses`,
  `/game/rooms`, `/game/rooms/<code>`, `/game/sessions/<id>`; as of T4, also `/game/games*`,
  `/game/courses/<id>/roster*`, and `/game/my-sessions` — the last two replacing `/game/my-games`
  and `/game/my-active-sessions`, which were removed), plus `/api/auth/exchange-temp` and
  `/api/auth/oauth2-callback` used directly by `LoginPage`, and socket.io at `/socket.io`.
- **Dev/build config (outside `src/`, read from `../vite.config.ts`):** dev server on port 5173, proxying `/api` and `/socket.io` (with WebSocket support) to `http://localhost:8000`. Production builds use `base: '/host/'`, which is what `import.meta.env.BASE_URL` resolves to for the router `basename`.

## Gotchas

- **Auth is client-side presence only.** `RequireAuth` checks that a token string exists, not that it is valid or unexpired (unlike the Player app, which has `isTokenExpired`). A bad token is only discovered when an API call or socket connection fails.
- **The host app doesn't check the user's role.** Nothing in `src/` verifies that the signed-in user is allowed to host; that is presumably enforced by the backend (not read).
- **`types/game.ts` is a hand-written copy of the wire format.** Nothing here generates or validates it against the backend, so the field names (camelCase, e.g. `questionId`, `playerCount`) must match what the server actually sends. Whether they do is not checkable from the frontend.
- **`AnswerReveal` includes `Record<string, never>`**, an empty-object member. I believe this is why `pages/game/ResultsPage.tsx` and `GameOverPage.tsx` use `as` casts on it, but that is my inference from the type and casts, not something the code states.
- **`LeaderboardEntry` is exported but not imported anywhere in `src/`** (grep found no use), so it looks unused. Whether it is reserved for a future feature is unclear.
- **The Host types differ from the Player's `types/game.ts`.** The host's `SyncStatePayload` carries the player list and current question, and its `QuestionPayload` includes `gradingType`, `editDistance` and `startedAt`; the player's versions omit those. There is no shared types package between the apps.
- **Hardcoded path assumptions.** `LoginPage` uses `/host/login` and `/api/...`; the dev proxy and the production `/host/` base are the only config that makes these resolve. How `/host/` and `/api` are served in production (reverse proxy, Docker) is not visible from `frontend/host/`.
