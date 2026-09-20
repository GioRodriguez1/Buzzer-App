# common/

Cross-cutting plumbing shared by routers, services and `main.py`: auth dependencies, the error
type hierarchy and its HTTP handlers, logging setup, and the rate limiter. No business logic.

## Contents

- `dependencies.py` — FastAPI auth dependencies, chained: `_token_from_request` finds the JWT
  (`Authorization: Bearer` header, else the `access_token` cookie); `get_current_user` verifies it and
  loads the `User` from the DB; `require_admin` (role `ADMIN`) and `require_user` (rejects `GUEST`)
  gate on that user's role. `get_refresh_token` reads the `refresh_token` cookie. Flow below.
- `exceptions.py` — `BuzzerError(code, message, status_code=400)` plus `NotFoundError` (404),
  `ForbiddenError` (403), `UnauthorizedError` (401), `ConflictError` (409).
  `register_exception_handlers(app)` installs handlers for `BuzzerError`, `RequestValidationError`
  (422) and a catch-all `Exception` (500).
- `logging.py` — `configure_logging()`: structlog over stdlib logging. Dev = console renderer at
  DEBUG; otherwise JSON at INFO, with `uvicorn.access` quieted unless stress-test mode is on.
- `rate_limit.py` — the shared slowapi `limiter` and its key function (client IP, with the dev and
  stress-test exceptions below).
- `__init__.py` — empty; import from the modules directly.

## How it fits in

`main.py` wires all three pieces: `configure_logging()` at import time, `register_exception_handlers(app)`,
and `limiter` onto `app.state` with `SlowAPIMiddleware`. Routers `admin`, `auth` and `game` import the
dependencies and exceptions; only `auth` applies the limiter (`5/15minutes`, `10/minute`,
`10/15minutes`). Of the services, only `game_service` raises the `BuzzerError` subclasses.

`dependencies.py` imports upward into `services.auth_service`, `models.user` and `database`, while
services import `exceptions.py`. Keep `exceptions.py` free of internal imports or this becomes a cycle.

### Auth flow for one request

```
request
  |-- Authorization header --> HTTPBearer(auto_error=False) --> credentials object | None
  |-- access_token cookie  --> Cookie()                     --> str | None
  v
_token_from_request    header wins; the cookie is used only when there is no Bearer header
  |                    (an invalid header token is NOT retried against the cookie).
  |                    Returns str | None. Finds the token, validates nothing.
  v                                                get_db --> DB session
get_current_user <----------------------------------------+
  1. no token                        -> 401 "Authentication required"
  2. decode_token (RS256 sig + exp)  -> 401 "Invalid or expired token"
  3. token_type not access / temp    -> 401 "Invalid token type"
  4. load User by `sub`              -> 401 "User not found"   (one DB read per request)
  |  returns the User
  v
require_admin        role != ADMIN -> 403 "Admin access required"
require_user         role == GUEST -> 403 "Authenticated account required"
  v
route handler receives the User
```

All of these are `BuzzerError`s, so the client sees `{"error": "UNAUTHORIZED" | "FORBIDDEN",
"message": ...}`. Three token paths do not go through `get_current_user`:

- `POST /auth/exchange-temp` calls `_token_from_request` directly, decodes the token itself and
  requires `token_type == "temp"` (why `auth.py` imports the underscore-named helper).
- `POST /auth/refresh` uses `get_refresh_token` (cookie only, no header), then decodes it and
  requires `token_type == "refresh"`.
- `websocket/middleware.authenticate_socket` repeats steps 2-4 on the socket.io `auth` dict instead
  of reusing `get_current_user`.

## Gotchas

- **Error shapes are not uniform.** `BuzzerError` and the 500 handler return
  `{"error": CODE, "message": ...}`; validation errors return
  `{"error": "VALIDATION_ERROR", "detail": [...]}` — `detail`, not `message`. Two cases bypass this
  module: `HTTPException` (used by `POST /admin/games/import`) gives FastAPI's default
  `{"detail": "..."}`, and slowapi's stock handler returns its own 429 body. Clients must handle all
  of them. The 422 handler has to keep `jsonable_encoder`: Pydantic v2 puts raw exceptions in `ctx`
  and a plain `JSONResponse` would crash with a generic 500.
- **`temp` tokens authenticate everywhere.** `get_current_user` accepts token types `access` and
  `temp`. A `temp` token (15 min, issued after the OAuth2 callback, meant for
  `POST /api/auth/exchange-temp`) therefore also passes `require_admin` / `require_user` until it
  expires. `websocket/middleware.py` applies the same rule. `refresh` tokens are rejected.
- **Privileges come from the DB row, not from the token or where it came from.** The access token
  carries a `role` claim, but `require_admin` / `require_user` check `user.role` on the row loaded
  per request, so a demotion applies on the next request. Header and cookie tokens go through
  identical checks, and the cookie's name (`access_token`) says nothing about the token's
  `token_type`: a `temp` token in that cookie is still `temp`.
- **Nothing in the backend sets the `access_token` cookie.** The only `set_cookie` is the
  `refresh_token` cookie in `routers/auth.py`; login, `exchange-temp`, guest and refresh return the
  access token in the JSON body. The cookie branch of `_token_from_request` only works if something
  outside the backend sets that cookie (frontends and Traefik were not checked).
- **Rate limits never fire in development.** In dev the key function returns a fresh UUID for every
  request, so the `auth` limits can only be exercised with non-dev settings. Requests carrying an
  `X-Stress-Key` header equal to `STRESS_TEST_KEY` get the same treatment.
- `_token_from_request` is underscore-prefixed but imported by `routers/auth.py`
  (`exchange-temp`), so treat it as semi-public before renaming.
