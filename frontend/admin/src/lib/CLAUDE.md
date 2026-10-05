# frontend/admin/src/lib/

## Purpose

Small non-visual helpers shared across the Admin app: an HTTP client for the backend REST API
(including multipart upload and file download) and a Tailwind class-name combiner. No React
components and no socket code live here. This is the admin's own copy; the Host and Player apps
have separate `lib/` directories.

## Contents

| File | Exports | What it does |
|---|---|---|
| `api.ts` | `api` (`get`, `post`, `put`, `patch`, `delete`, `postForm`, `download`) | `fetch` wrapper. Every path is prefixed with `/api`. Reads `localStorage['token']` on each call and, if present, sends `Authorization: Bearer <token>`. **JSON methods** (`get`/`post`/`put`/`patch`/`delete`) go through the internal `apiFetch`, which always sends `Content-Type: application/json`, JSON-stringifies a body if one is given, and on a non-OK response throws `Error(detail)` from the response JSON's `detail` field or `HTTP <status>` if there is none. On success returns parsed JSON, or `{}` for an empty body. **`postForm(path, FormData)`** POSTs multipart form data with only the auth header (no `Content-Type`, so the browser sets the multipart boundary) and has its own copy of the same error/parse handling. **`download(path)`** GETs with the auth header, reads the filename from the `Content-Disposition` header (matches only `filename="..."` in quotes; falls back to `download`), turns the response into a blob, and clicks a temporary `<a download>` link to save it. Returns nothing. The `<T>` generic is only a type annotation; nothing validates response shapes. |
| `utils.ts` | `cn` | `cn(...inputs)` = `twMerge(clsx(inputs))`: joins conditional class names and resolves conflicting Tailwind classes so later ones win. Since T9 `twMerge` comes from `extendTailwindMerge`, configured with the preset's custom font sizes (`text-heading-3`, `text-eyebrow`, …) and shadows (`shadow-1`/`-2`); without that, tailwind-merge reads `text-heading-3` as a colour and deletes the real colour class. The size list must match `frontend/shared/theme/tailwind-preset.ts`. |

## How it fits in

- **`api`** is imported by all nine pages in `../pages/`. Verified from reading them: `put` is used by `CoursesPage`, `GamesPage`, `UserDetailPage` and `QuestionEditorPage`; `patch` only by `RosterPage`; `postForm` only by `GamesPage` (game JSON import); `download` by `SessionsPage` (report and export) and `QuestionEditorPage` (game export). Paths passed in are relative to `/api`, mostly `/admin/...`.
- **`cn`** is imported by `../components/ui/button.tsx`, `card.tsx` and `input.tsx`.
- The two files don't import each other.
- **The token is not managed here.** `api.ts` only reads `localStorage['token']`. It's written by `../pages/LoginPage.tsx`, removed by the logout handler in `../App.tsx`, and `App.tsx`'s `RequireAdmin` also reads it.
- **Unlike the Host and Player apps, no code outside `lib/` calls `fetch` directly**; all admin HTTP goes through `api`. (Grep of `src/` for `fetch(` outside `lib/` found none.)

## Gotchas

- **Differs from the other apps' `lib/`.** `utils.ts` is identical to the host's (diffed). `api.ts` is a superset: the host's has `get`/`post`/`delete`, the player's `get`/`post`, and this one adds `put`, `patch`, `postForm` and `download`. The player's `utils.ts` additionally has `isTokenExpired`, which admin lacks, so the admin app never checks token expiry client-side.
- **No 401 handling.** None of these functions clear the token or redirect on any status; they throw. Callers show the message. An expired token keeps passing `RequireAdmin` (which only checks that a token exists) until an API call fails.
- **`postForm` and `download` don't share `apiFetch`**, so error handling is duplicated three times. `postForm` and `download` also can't be overridden with custom headers (`apiFetch` can, via `opts.headers`, though no caller does).
- **`download` details not tested:** it calls `URL.revokeObjectURL(url)` immediately after `a.click()`, and the filename regex requires double quotes. I did not run a download in a browser, so whether either causes problems in practice is unverified. An error body is only parsed as JSON on failure.
- **`BASE = '/api'` is hardcoded.** I did read `frontend/admin/vite.config.ts`: in dev it proxies `/api` to `http://localhost:8000` (port 5175 for the admin dev server), and `base` is `/admin/` in production builds. How `/api` is routed in production is not visible from the frontend, and I did not check the host or player configs or any Docker/reverse-proxy setup.
- **Non-JSON success bodies:** a 2xx response with non-JSON text would throw from `JSON.parse` (uncaught in `apiFetch` and `postForm`). No page exercises this that I saw, and I haven't tested it.
