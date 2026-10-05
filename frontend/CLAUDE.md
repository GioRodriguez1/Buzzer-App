# frontend/

## Purpose

The client side of Buzzer, split into **three independent single-page apps**, each a React 18 +
TypeScript + Vite + Tailwind project with its own `package.json`, lockfile and `src/`:

| App | Who uses it | What it does | Talks to backend via | Details |
|---|---|---|---|---|
| `host/` | Teacher, on the big screen | Sign in, create a room from a course and quiz, show QR code and room code, run the game (lobby, question, results, game over) | REST + socket.io | `host/src/CLAUDE.md` |
| `player/` | Students, on phones | Enter room code, join as guest / UW NetID / local account, answer questions, see result and rank | REST + socket.io | `player/src/CLAUDE.md` |
| `admin/` | Course staff / admins | Manage courses and rosters, users and guests, games and questions, session exports and reports | REST only | `admin/src/CLAUDE.md` |

There is no `frontend/`-level `package.json` and no shared package or workspace. Besides the three
app folders, the only thing here is `shared/theme/` (T9), three dependency-free files every app
consumes by relative path: `tokens.css` (the semantic colour tokens for the light and dark
themes, including the answer-tile colours `tile-*`, plus the global focus outline; the **only**
file allowed to contain colour literals; the former gameplay "stage" token scopes were removed in
T9 R5), `tailwind-preset.ts` (replaces Tailwind's colour palette and radius scale with those
tokens, adds the Notion type scale and `shadow-1`/`-2`) and `theme.ts` (read/set/subscribe to
`<html data-theme>`, persisted in `localStorage['buzzer-theme']`). Spec:
`docs/plans/t9-ui-theming.md`. (The repo root's `package.json` drives all
three; see below.) The backend lives in `backend/` and is owned by a different teammate.

## Contents

### Per-app files (same layout in all three apps)

| File | What it is |
|---|---|
| `index.html` | Vite entry HTML: `<div id="root">` and `<script src="/src/main.tsx">`. Titles: `Buzzer — Host`, `Buzzer`, `Buzzer Admin`. Each has an inline theme bootstrap `<script>` in `<head>` that sets `data-theme` before first paint (duplicated ×3 on purpose; keep it in sync with `shared/theme/theme.ts`). Pinch-zoom is allowed in all three. |
| `package.json` / `package-lock.json` | Scripts: `dev` (`vite`), `build` (`tsc -b && vite build`), `preview`. Names `buzzer-host`, `buzzer-player`, `buzzer-admin`. |
| `vite.config.ts` | Dev port and proxy, production `base`, and `server.fs.allow: ['..']` so dev can serve `../shared/theme/`. See table below. |
| `tailwind.config.ts` | Scans `./index.html` and `./src/**/*.{ts,tsx}`; `presets: [preset as unknown as Partial<Config>]` from `../shared/theme/tailwind-preset`. No plugins. Raw palette classes (`bg-slate-800`) therefore generate no CSS. |
| `postcss.config.js` | `tailwindcss` and `autoprefixer`. |
| `tsconfig.json` | Strict TypeScript for `src/`: `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `jsx: react-jsx`, `noEmit`. |
| `tsconfig.node.json` | TypeScript settings for `vite.config.ts`, `tailwind.config.ts` and `../shared/theme/tailwind-preset.ts`. `composite` with `rootDir: ".."` and `outDir`/`tsBuildInfoFile` under the app's own `node_modules/.tmp/`, so `tsc -b` never writes `.js`/`.d.ts` beside the sources (an emitted `tailwind.config.js` / `vite.config.js` would shadow the `.ts` and silently ignore edits). `tsconfig.json` also includes `../shared/theme/theme.ts`. |
| `src/` | The app source; has its own `CLAUDE.md`, with `pages/`, `components/`, `lib/` below it. |

`tailwind.config.ts`, `postcss.config.js`, `tsconfig.json` and `tsconfig.node.json` are **identical
in all three apps** (`diff` found no differences against the host's).

### What differs between the apps

| | host | player | admin |
|---|---|---|---|
| Dev port | 5173 | 5174 | 5175 |
| Production `base` | `/host/` | `/player/` | `/admin/` |
| Dev proxy | `/api`, `/socket.io` (ws) | `/api`, `/socket.io` (ws) | `/api` only |
| `socket.io-client` | yes | yes | no |
| `qrcode.react` | yes | no | no |
| Other runtime deps (all three) | `react`, `react-dom`, `react-router-dom`, `clsx`, `tailwind-merge`, `lucide-react`, `@fontsource-variable/inter` (self-hosted Inter, imported in `main.tsx`) | same | same |

All dev proxies target `http://localhost:8000` (the backend). Every app builds its router with
`basename={import.meta.env.BASE_URL}`, so the production `base` above is also the URL prefix each
app's routes live under.

### Related files outside `frontend/` that build and serve it

| File | Role (read-only; not part of this directory) |
|---|---|
| repo-root `package.json` | Scripts `dev` (all three via `concurrently`), `dev:host`, `dev:player`, `dev:admin`, `build` (builds the three in sequence), `install:all`. Each script runs the app's own npm scripts with `--prefix frontend/<app>`. |
| `docker-compose.yml` | Runs an `nginx` container on host port 8080 with `nginx/nginx.dev.conf`, mounting each app's `dist/` folder (`frontend/<app>/dist`) at `/usr/share/nginx/html/<app>`, plus the `backend` service. |
| `nginx/nginx.dev.conf` | `/api/` and `/socket.io/` (WebSocket upgrade, 1h timeouts) proxied to `backend:8000`; `/host/`, `/player/`, `/admin/` served as static files with `try_files ... /<app>/index.html` (SPA fallback); `/` redirects to `/player/`. |
| `nginx/Dockerfile` | Multi-stage: builds all three apps with Node 20, then copies each `dist/` into an nginx image and `nginx/nginx.prod.conf` as its config. |

## How it fits in

- **Data flow:** the host and player apps connect to the backend over socket.io (`/socket.io`) for live game events, and use REST under `/api` for sign-in, room lookup and creation. The admin app is REST only. Details of each app's events and endpoints are in the app-level CLAUDE.md files.
- **Cross-app links:** the host's lobby QR code and room panel encode `<origin>/player/join?code=<code>`, which is the player app's `/join` route (the player app auto-submits a `?code=`). After OAuth2 sign-in, both host and player send the user through `/api/auth/oauth2-callback?redirect_to=/host/login` or `/player/login`, and the matching app's `LoginPage` exchanges the temp token. These links work because nginx serves all three under one origin at `/host/`, `/player/`, `/admin/`.
- **Running it:** `npm run install:all` then `npm run dev` from the repo root starts all three Vite dev servers (each on its own port, proxying to a backend on `localhost:8000`). Under Docker, `npm run build` populates the `dist/` folders that the compose file mounts into nginx on port 8080.

## Gotchas

- **The apps share only `shared/theme/` plus conventions.** No shared package or workspace (files under `shared/` cannot import `react` or other npm packages: nothing resolves there). `Button`, `Card`, `Input`, `cn`, `api`, and the OAuth exchange logic are copied per app. From the app-level docs: admin's `components/ui` and `lib/utils.ts` match the host's exactly (`diff` must stay empty); the player's UI components are restyled copies; each `api.ts` has a different set of methods (host: `get/post/delete`, player: `get/post`, admin: adds `put/patch/postForm/download`); `TimerBar` exists only in host and player and differs; each app has its own `types/game.ts` (host and player, different shapes) or none (admin). A fix in one app won't reach the others.
- **All three apps use the same `localStorage['token']` key.** When served through nginx they share one origin, so I expect the browser to share that value across `/host/`, `/player/` and `/admin/`; signing out or clearing the token in one (for example the player's "Play Again", which removes it) would sign out the others in the same browser, and signing in as one role replaces another's token. This is my reading of the code and nginx config; I have not tried it. In Vite dev mode the apps are on different ports, hence different origins, so they would not share it.
- **Client-side auth is presence-only in host and admin** (`RequireAuth` / `RequireAdmin` just check that a token exists); only the player checks `exp` (`isTokenExpired`). None of the apps handle a 401 by clearing the token. Whether the backend restricts host and admin endpoints by role has not been read.
- **T9 guards.** `npm run check:ui` (repo root) rejects raw palette utilities, colour literals, `dark:` variants, per-element focus rings / `outline-none` and `rounded-3xl` in every app's `src/`; `npm run check:contrast` recomputes WCAG contrast for all token pairs in `shared/theme/tokens.css` (report in `docs/ui/contrast-report.md`). Theme state is shared across apps under nginx (one origin), not in Vite dev (different ports).
- **Type-checking is strict and gates production builds.** `build` runs `tsc -b` before `vite build`, with `noUnusedLocals` and `noUnusedParameters` on, so an unused import or variable fails the build (dev mode via `vite` does not type-check).
- **`nginx/Dockerfile` copies `nginx/nginx.prod.conf`, which is not in the repository.** `git ls-files` shows only `nginx/Dockerfile` and `nginx/nginx.dev.conf`. So that Docker build would fail unless the file exists elsewhere (for example untracked). How production serves the apps is therefore not verified; I only know how the dev nginx config does it.
- **The dev compose setup serves pre-built files.** `nginx.dev.conf` serves `frontend/<app>/dist`, which is git-ignored (only `.gitkeep` is tracked), so those folders are empty until `npm run build` is run. For hot reload, use the Vite dev servers instead.
- **The backend was not read for any of these docs.** Every statement about server behavior (socket event semantics, what endpoints enforce, reconnect handling, the `/api` and `/socket.io` contract) comes from the frontend's own code. Open questions collected from the app docs that need the backend teammate: whether a reconnecting player gets the current question re-sent (player app), whether host/admin endpoints enforce roles, what "updated" / "deactivated" mean in the roster import result, and whether the question `answer_data` shapes the admin editor writes (snake_case `answer_points` vs camelCase `acceptedAnswers`) match what the server expects.
- **Known display issue to verify:** several admin pages contain literal backslash-`u` escapes in JSX text that I expect to render verbatim (see `admin/src/pages/CLAUDE.md`). Unverified in a browser.
