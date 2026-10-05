# frontend/host/src/lib/

## Purpose

Small non-visual helpers shared across the Host app: an HTTP client for the backend REST API
(including multipart upload and file download) and a Tailwind class-name combiner. No React
components and no socket code live here.

## Contents

| File | Exports | What it does |
|---|---|---|
| `api.ts` | `api` (`get`, `post`, `put`, `patch`, `delete`, `postForm`, `download`) | `fetch` wrapper. Every path is prefixed with `/api`. Reads `localStorage['token']` on each call and, if present, sends `Authorization: Bearer <token>`. **JSON methods** (`get`/`post`/`put`/`patch`/`delete`) go through the internal `apiFetch`, which always sends `Content-Type: application/json`, JSON-stringifies a body if one is given, and on a non-OK response throws `Error(detail)` from the response JSON's `detail` field or `HTTP <status>` if there is none. On success returns parsed JSON, or `{}` for an empty body. **`postForm(path, FormData)`** POSTs multipart form data with only the auth header (no `Content-Type`, so the browser sets the multipart boundary) and has its own copy of the same error/parse handling. **`download(path)`** GETs with the auth header, reads the filename from the `Content-Disposition` header (matches only `filename="..."` in quotes; falls back to `download`), turns the response into a blob, and clicks a temporary `<a download>` link to save it. Returns nothing. The `<T>` generic is only a type annotation; nothing validates response shapes. As of T4, byte-identical to the Admin app's copy — Host's earlier `get`/`post`/`delete`-only version was replaced wholesale so the new CRUD pages (`GamesPage`, `QuestionEditorPage`, `RosterPage`) had `put`/`patch`/`postForm`/`download` to use. |
| `utils.ts` | `cn` | `cn(...inputs)` = `twMerge(clsx(inputs))`: joins conditional class names and resolves conflicting Tailwind classes so later ones win. Since T9 `twMerge` comes from `extendTailwindMerge`, configured with the preset's custom font sizes (`text-heading-3`, `text-eyebrow`, …) and shadows (`shadow-1`/`-2`); without that, tailwind-merge reads `text-heading-3` as a colour and deletes the real colour class. The size list must match `frontend/shared/theme/tailwind-preset.ts`. |

## How it fits in

- **`api`** is imported by every page in `../pages/`. Method usage: `put` by `GamesPage` and
  `QuestionEditorPage`; `patch` only by `RosterPage`; `postForm` only by `GamesPage` (game JSON
  import); `download` by `HomePage` (T4: session summary/scores) and `QuestionEditorPage` (game
  export). Paths (all relative to `/api`): `LoginPage` (`POST /auth/login`), `HomePage` (`GET
  /game/my-courses`, `/game/games`, `/game/my-sessions`; `POST /game/rooms`; `DELETE
  /game/sessions/<id>`; `download` of `.../report` and `.../export` — all T4 except `my-courses`
  and `/game/rooms`), `GamesPage` (`/game/games*`, T4), `QuestionEditorPage`
  (`/game/games/<id>/questions*`, `/game/games/<id>/export`, T4), `RosterPage`
  (`/game/courses/<id>/roster*`, T4) and `game/GameLayout.tsx` (`GET /game/rooms/<code>`).
- **`cn`** is imported by `../components/ui/button.tsx`, `card.tsx` and `input.tsx`. `TimerBar` does not use it.
- The two files don't import each other.
- **The token is not managed here.** `api.ts` only reads `localStorage['token']`. It is written by `LoginPage` and removed by `HomePage` (sign out). `App.tsx` (`RequireAuth`) and `GameLayout` (socket `auth` callback) read it separately.

## Gotchas

- **Not everything goes through `api`.** `LoginPage` calls `fetch('/api/auth/exchange-temp', ...)` directly, with its own `Authorization: Bearer <tempToken>` header, so it doesn't use `api`'s stored token. The socket.io connection in `GameLayout` is also separate.
- **No 401 handling.** `api.ts` doesn't clear the token or redirect on 401 (or any status); it just throws. Callers decide what to do. `HomePage` shows "Are you still logged in?" on any failure in its initial load.
- **`BASE = '/api'` is hardcoded**, with no environment variable. It relies on whatever proxies or serves `/api` in dev and production. I did not check `vite.config.*` for how that's set up, so how `/api` gets routed is unverified.
- **Custom headers merge last.** `opts.headers` overrides both `Content-Type` and `Authorization` if a caller passes them. No current caller does.
- **`postForm` and `download` don't share `apiFetch`**, so error handling is duplicated three times (same as the Admin app's identical copy — see its `lib/CLAUDE.md`).
- **Empty or non-JSON success bodies:** a 2xx response with non-JSON text would throw from `JSON.parse` (not caught). Not exercised by any caller I looked at, and I haven't tested it.
