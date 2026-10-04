# frontend/player/src/lib/

## Purpose

Small non-visual helpers shared across the Player app: an HTTP client for the backend REST API, a
Tailwind class-name combiner, and a client-side JWT expiry check. No React components and no
socket code live here. This is the player's own copy; the Host app has a separate
`frontend/host/src/lib/` (see Gotchas for how they differ).

## Contents

| File | Exports | What it does |
|---|---|---|
| `api.ts` | `api` (`get`, `post`) | Thin wrapper around `fetch`. Every path is prefixed with `/api`. Reads `localStorage['token']` on each call and, if present, sends `Authorization: Bearer <token>`. Always sends `Content-Type: application/json`. `post` JSON-stringifies the body if one is given. On a non-OK response it tries to parse JSON and throws `Error(detail)` using the response's `detail` field, or `HTTP <status>` if there is none. On success it returns the parsed JSON, or `{}` if the body is empty. The `<T>` generic is only a type annotation; nothing validates the response shape. |
| `utils.ts` | `cn`, `isTokenExpired` | `cn(...inputs)` = `twMerge(clsx(inputs))`: joins conditional class names and resolves conflicting Tailwind classes. Since T9 `twMerge` comes from `extendTailwindMerge` with the preset's custom font sizes and shadows (keep the list in sync with `frontend/shared/theme/tailwind-preset.ts`), so `text-heading-3` no longer deletes `text-on-primary`. `isTokenExpired(token)` returns `true` if the token is `null`/empty, can't be decoded, or its `exp` claim is in the past (a missing `exp` counts as expired). It base64-decodes the JWT's payload segment in the browser; it does **not** verify the signature. |

## How it fits in

- **`api`** is imported by `../pages/JoinPage.tsx` (`GET /game/rooms/<code>/ping`) and `../pages/NamePage.tsx` (`POST /auth/guest`, `POST /auth/login`). Paths are relative to `/api`.
- **`cn`** is imported by `../components/ui/button.tsx`, `card.tsx` and `input.tsx`. `TimerBar` does not use it.
- **`isTokenExpired`** is imported by `../pages/NamePage.tsx` (to decide whether the player is already signed in) and `../pages/game/GameLayout.tsx` (to bounce an expired token back to `/name/<code>`).
- The two files don't import each other.
- **The token is not managed here.** `api.ts` only reads `localStorage['token']`. It's written by `NamePage` and `LoginPage`, removed by `GameLayout` (when expired) and `GameOverPage` ("Play Again"). `GameLayout` also reads it for the socket `auth` callback.

## Gotchas

- **Differs from the host's `lib/`.** Compared against `frontend/host/src/lib/`: the player `api` has no `delete` method (the host does, used for deleting sessions), and the player `utils.ts` has `isTokenExpired` (the host's has only `cn`). Otherwise `api.ts` is identical.
- **Not everything goes through `api`.** `../pages/LoginPage.tsx` calls `fetch('/api/auth/exchange-temp', ...)` directly with its own temp-token header, and the socket.io connection in `GameLayout` is separate.
- **`isTokenExpired` is only a client-side convenience.** It cannot tell whether the server still accepts the token; it only checks the `exp` claim locally. It also depends on the token being a JWT with a payload segment; anything else returns `true`. Clock skew between the device and server is not accounted for.
- **No 401 handling in `api.ts`.** It does not clear the token or redirect on any status; it just throws, and callers decide what to do (e.g. `JoinPage` shows "Room not found" for any failure of the ping, including a network error or auth error).
- **`BASE = '/api'` is hardcoded**, no environment variable. How `/api` is routed in dev and production (Vite proxy, reverse proxy) was not checked; I have not read `vite.config.*`.
- **Custom headers merge last**, so `opts.headers` would override `Content-Type` or `Authorization`. No current caller passes any.
- **Non-JSON success bodies:** a 2xx response with non-JSON text would throw from `JSON.parse`, uncaught. No caller exercises this, and I didn't test it.
- No `put`/`patch`/`delete`; only `get` and `post` exist here.
