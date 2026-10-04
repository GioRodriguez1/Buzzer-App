# frontend/admin/src/

## Purpose

Source root of the **Admin app**: a sidebar-based management console for the people who run
Buzzer. From it an admin manages courses and their rosters, users (with per-user course access —
the per-user *game* access grant panel was removed in T4; course-level HOST access is now the only
access model) and guest accounts, games and their questions, and past game sessions (with report
and CSV exports). It is one of three separate frontends (`host`, `player`, `admin`) under `frontend/`,
each with its own `src/`, `package.json` and Vite config. Unlike the other two, it is ordinary
request/response CRUD: no socket.io, no live game state.

## Contents

Files directly in this directory:

| File | What it does |
|---|---|
| `main.tsx` | Entry point (loaded by `../index.html`). Renders `<App />` inside `<StrictMode>` into `#root`. Imports `@fontsource-variable/inter` before `index.css`. Byte-identical to the host's and player's `main.tsx`. |
| `App.tsx` | Router **and** app shell. `BrowserRouter` with `basename={import.meta.env.BASE_URL}`. Defines two components inline: `RequireAdmin` (redirects to `/login` if `localStorage['token']` is missing, otherwise renders `<Outlet />`) and `AdminLayout` (left sidebar titled "Buzzer Admin" with `NavLink`s ordered, as of T4, Users, Courses, a visual break, then Games, Sessions, Guests — foregrounding the two admin-only tasks; a `ThemeToggle` and a Logout button that removes the token and navigates to `/login`, and a `<main>` area holding `<Outlet />`). The active `NavLink` gets a 3px `primary` bar via a `before:` pseudo-element. Routes are listed below. |
| `index.css` | `@import '../../shared/theme/tokens.css'` (first line; T9 tokens, page colours, global focus outline), then the three Tailwind directives and `box-sizing: border-box`. Same rules as the host's (only the brace formatting differs). |

Routes in `App.tsx`:

| Path | Page | In sidebar? |
|---|---|---|
| `/login` | `LoginPage` (outside the auth gate and layout) | no |
| `/courses` | `CoursesPage` | yes |
| `/courses/:courseId/roster` | `RosterPage` | no (from Courses) |
| `/users` | `UsersPage` | yes |
| `/users/:userId` | `UserDetailPage` | no (from Users) |
| `/guests` | `GuestsPage` | yes |
| `/games` | `GamesPage` | yes |
| `/games/:gameId/questions` | `QuestionEditorPage` | no (from Games) |
| `/sessions` | `SessionsPage` | yes |
| `*` | redirects to `/courses` | n/a |

Everything except `/login` is nested inside `RequireAdmin` and `AdminLayout`.

Subdirectories (each has its own `CLAUDE.md` with per-file detail):

| Directory | What's in it |
|---|---|
| `pages/` | Nine flat page files, one per route above. Each holds its own state, calls `api`, and re-declares the small TypeScript types it needs. |
| `components/` | `ui/` primitives: `Button` (+ `buttonClasses`), `Card` (+ `CardHeader`, `CardTitle`, `CardContent`), `Input`, `Select`, `Textarea`, `Badge`, `segmented` class helpers, `ThemeToggle`. Byte-identical to the host's copies; no `TimerBar`. |
| `lib/` | `api.ts` (`api.get/post/put/patch/delete/postForm/download` over `/api` with bearer token) and `utils.ts` (`cn`). |

There is **no `types/` directory** in the admin app. Response and form types (`Course`, `Game`, `UserItem`, `Question`, …) are declared inside the page files that use them, and are duplicated where two pages need the same shape (e.g. `Course` and `Game` appear in several pages).

## How it fits in

- **Flow:** `main.tsx` → `App.tsx` → `/login` (`LoginPage` stores the token and goes to `/courses`) → any page under the sidebar layout. The landing page after login, and the fallback for unknown paths, is `/courses`.
- **Dependency direction inside `src/`:** `App.tsx` imports every page; `pages` import from `components` and `lib`; `components` import from `lib`; `lib` imports nothing local.
- **Backend links:** all HTTP goes through `lib/api` under `/api`, mostly `/admin/...` (courses, roster, users, games, questions, sessions, exports, reports). `LoginPage` uses `/auth/login`. `SessionsPage` deletes via `/game/sessions/<id>`, the same endpoint the Host app uses. No page in this app opens a socket, and none calls `fetch` directly.
- **Dev/build config (outside `src/`, read from `../vite.config.ts`):** dev server on port 5175, proxying only `/api` to `http://localhost:8000` (no `/socket.io` proxy, unlike host and player). Production builds use `base: '/admin/'`, which is what `import.meta.env.BASE_URL` gives the router `basename`.
- **`../index.html`** matches the host's except for the title (`Buzzer Admin`), including the inline theme bootstrap script.
- **Relationship to the other apps:** the Admin app configures data that the Host and Player apps consume (games and questions, course access, rosters); the frontends don't import from one another; the only shared code is the dependency-free theme folder `frontend/shared/theme/` (T9 tokens, Tailwind preset, `theme.ts`). The `/game/...` endpoints Host uses (`my-courses`, and, as of T4, `games`/`my-sessions`/`courses/<id>/roster*`/`games/<id>/questions*`) reflect the course access `UserDetailPage` grants — `my-games`, which existed pre-T4 and read a separate per-game grant, was removed along with that grant panel; course-level HOST access is now the only access model, checked directly by the backend rather than inferred here.

## Gotchas

- **`RequireAdmin` only checks that a token exists.** Despite the name, it does not check the user's role, and does not check expiry (the admin app has no `isTokenExpired`). Whether non-admins can use `/admin/*` endpoints is up to the backend, which has not been read. An expired or invalid token shows the admin UI until the first API call fails, and no code clears the token on failure (see `lib/CLAUDE.md`).
- **`LoginPage` is local-account only.** The host and player login flows offer UW NetID SSO; admin has just username/password.
- **Sidebar items and routes are maintained by hand in `App.tsx`.** Adding a page means editing the imports, the route table, and (if it should be reachable from the sidebar) the `NavLink` list. `RosterPage`, `UserDetailPage` and `QuestionEditorPage` are reachable only from their list pages.
- **The layout is fixed at desktop width** (`w-56` sidebar next to `flex-1` content); I did not check how it behaves on a narrow screen and it has no responsive handling in the code I read.
- **Known display issue noted in `pages/CLAUDE.md`:** several pages contain literal backslash-`u` escapes in JSX text, which I expect to render verbatim. Unverified in a browser.
- **No shared types with the backend or other apps.** Field names (snake_case such as `display_name`, `max_players`) are hand-typed per page; whether they match the server is not checkable from the frontend.
