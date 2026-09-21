# frontend/host/src/lib/

## Purpose

Small non-visual helpers shared across the Host app: an HTTP client for the backend REST API and a
Tailwind class-name combiner. No React components and no socket code live here.

## Contents

| File | Exports | What it does |
|---|---|---|
| `api.ts` | `api` (`get`, `post`, `delete`) | Thin wrapper around `fetch`. Every path is prefixed with `/api`. Reads `localStorage['token']` on each call and, if present, sends `Authorization: Bearer <token>`. Always sends `Content-Type: application/json`. `post` JSON-stringifies the body if one is given. On a non-OK response it tries to parse JSON and throws `Error(detail)` using the response's `detail` field, or `HTTP <status>` if there is none. On success it returns the parsed JSON, or `{}` if the body is empty. Generic `<T>` on each method is only a type annotation; nothing validates the response shape. |
| `utils.ts` | `cn` | `cn(...inputs)` = `twMerge(clsx(inputs))`: joins conditional class names and resolves conflicting Tailwind classes so later ones win. |

## How it fits in

- **`api`** is imported by `../pages/LoginPage.tsx` (`POST /auth/login`), `../pages/HomePage.tsx` (`GET /game/my-courses`, `/game/my-games`, `/game/my-active-sessions`; `POST /game/rooms`; `DELETE /game/sessions/<id>`) and `../pages/game/GameLayout.tsx` (`GET /game/rooms/<code>`). Paths passed in are relative to `/api`.
- **`cn`** is imported by `../components/ui/button.tsx`, `card.tsx` and `input.tsx`. `TimerBar` does not use it.
- The two files don't import each other.
- **The token is not managed here.** `api.ts` only reads `localStorage['token']`. It is written by `LoginPage` and removed by `HomePage` (sign out). `App.tsx` (`RequireAuth`) and `GameLayout` (socket `auth` callback) read it separately.

## Gotchas

- **Not everything goes through `api`.** `LoginPage` calls `fetch('/api/auth/exchange-temp', ...)` directly, with its own `Authorization: Bearer <tempToken>` header, so it doesn't use `api`'s stored token. The socket.io connection in `GameLayout` is also separate.
- **No 401 handling.** `api.ts` doesn't clear the token or redirect on 401 (or any status); it just throws. Callers decide what to do. `HomePage` shows "Are you still logged in?" on any failure in its initial load.
- **`BASE = '/api'` is hardcoded**, with no environment variable. It relies on whatever proxies or serves `/api` in dev and production. I did not check `vite.config.*` for how that's set up, so how `/api` gets routed is unverified.
- **Custom headers merge last.** `opts.headers` overrides both `Content-Type` and `Authorization` if a caller passes them. No current caller does.
- **No `put`/`patch`**; only `get`, `post`, `delete` exist.
- **Empty or non-JSON success bodies:** a 2xx response with non-JSON text would throw from `JSON.parse` (not caught). Not exercised by any caller I looked at, and I haven't tested it.
