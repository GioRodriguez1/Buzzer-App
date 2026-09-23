# T4 — UI Restructuring: Host and Admin Interfaces

> Draft spec, produced by the Elephant design-discussion process for T3/T4. Not yet
> Goldfish-tested. No implementation should start from this document until (a) it has been
> Goldfish-tested in a fresh session and (b) the backend contract in "Backend dependency" has
> actually been agreed with Leo — everything under "Frontend" below assumes that contract exists.

## Problem

The Admin app (`/api/admin/*`, every route `require_admin`) currently owns essentially all
configuration: courses, rosters, users, games, questions, and session exports/reports. The Host
app only runs live games — it can create a room from an existing game and step through the four
in-game screens, but cannot create a game, edit a question, manage a course roster, or download
anything about a finished session. T4 requires giving Host five capabilities it doesn't have today
(session summary + score downloads, roster management, full game/question management, and
course-scoped games) while restructuring Admin to foreground its own admin-only tasks (user
accounts, course creation, access grants) and keep everything it already does as secondary — all
without bypassing the existing role/permission system.

Two facts from the pre-design sync change what "restructuring" means here:
1. **T7 is already merged.** Admin's `QuestionEditorPage.tsx` (1095 lines) already authors all six
   question types, including the canvas `click_region` picker. Whatever Host gets for question
   authoring has to carry all six types, not four.
2. **No backend surface exists for any of this.** `Game` has no `course_id` column, and every
   game/question/roster/report route lives under `/api/admin/*`, `require_admin` only. This is not
   solely a frontend task — it depends on backend work not yet designed by Leo (see below).

## Technical Plan

Duplicate Admin's game/question/roster management pages into Host (matching this repo's existing
zero-code-sharing-between-apps convention), pointed at a new set of host-scoped backend routes
proposed below. Add a `course_id` field to `Game`, surfaced as a required course picker on both
apps' game-creation forms. Reorder Admin's sidebar to foreground Users/Courses over
Games/Sessions/Guests, with no functional change to Admin beyond the `course_id` field addition.
No new live-game (socket.io) surface in Admin — admins already pass every host/player access check
today by using the existing Host and Player apps under their own account.

### Every file this touches

| File | What changes |
|---|---|
| `backend/app/models/game.py` | `Game` gains `course_id` (FK `courses.id`) — **Leo's**, proposed below |
| `backend/app/schemas/admin.py` | `GameCreate`/`GameUpdate`/`GameResponse` gain `course_id` — **Leo's** |
| new Alembic revision | backfill/nullability strategy for existing `Game` rows — **Leo's**, open question |
| `backend/app/routers/game.py` | new host-scoped routes for roster, game/question CRUD, session report, widened session listing — **Leo's**, proposed below |
| `frontend/admin/src/App.tsx` | reorder sidebar `NavLink`s: Users, Courses first; Games, Sessions, Guests after a visual break |
| `frontend/admin/src/pages/GamesPage.tsx` | add a required course `<select>` (from `GET /admin/courses`) to the create and edit forms |
| `frontend/admin/src/pages/QuestionEditorPage.tsx` | no functional change (six types already implemented) |
| `frontend/host/src/lib/api.ts` | replace with a copy of `frontend/admin/src/lib/api.ts` (adds `put`, `patch`, `postForm`, `download` — host currently only has `get`/`post`/`delete`) |
| `frontend/host/src/pages/GamesPage.tsx` (new) | copy of `frontend/admin/src/pages/GamesPage.tsx` (248 lines), repointed at the new host routes, course `<select>` sourced from `/game/my-courses` |
| `frontend/host/src/pages/QuestionEditorPage.tsx` (new) | copy of `frontend/admin/src/pages/QuestionEditorPage.tsx` (1095 lines), repointed at the new host routes, all six question types carried over unchanged |
| `frontend/host/src/pages/RosterPage.tsx` (new) | copy of `frontend/admin/src/pages/RosterPage.tsx` (590 lines), repointed at the new host roster routes, course picker restricted to the host's own HOST-access courses |
| `frontend/host/src/pages/HomePage.tsx` | add a top nav row (Play / Manage Games / Roster); widen the existing session list to include `COMPLETED` sessions with Download Summary / Download Scores buttons |
| `frontend/host/src/App.tsx` | add routes `/games`, `/games/:gameId/questions`, `/courses/:courseId/roster` |
| `sample_games/*.json` | unchanged — see "Import and `course_id`" below |

## Alternatives

**Waiting for Leo vs. drafting a contract now.** Considered blocking the whole frontend design on
Leo finishing his own backend design first. Rejected for pace: drafting a contract now and handing
it to him lets both halves move in parallel, at the cost of some rework if he lands on a
meaningfully different shape.

**Host calling `/api/admin/*` directly instead of new `/api/game/*` routes.** Would need zero new
routes if `require_admin` were simply widened to also accept a host with course access. Rejected:
it collapses two different permission concepts (admin-only vs. host-scoped) onto one set of routes,
and every future admin-only route would need to remember to re-check "or is this a host with
access" by hand. Keeping `/api/game/*` for host-scoped actions matches the existing split (`admin`
vs. `game` routers) and reuses the `assert_host_can_use_course`/`assert_host_can_use_game` pattern
`game_service.py` already has for room creation.

**Sharing the question editor between apps vs. duplicating it.** A shared package would be a first
for this repo — today `Button`, `Card`, `api.ts` and even `utils.ts` are copied per app on purpose.
Duplicating the 1095-line `QuestionEditorPage.tsx` matches that convention but means two files to
update on every future question-type change; this codebase already has one documented instance of
that kind of duplication drifting (`fill_in_the_blank` text normalization differs today between
`record_answer` and `get_host_question_summary` in `game_service.py`). Chosen anyway, for
consistency with the rest of the codebase — flagged as the largest maintenance risk in this doc's
"Known open risks."

**New live-game UI inside Admin vs. relying on existing role checks.** Considered building a
lobby/question/results view inside Admin itself so an admin never has to leave it to host or play.
Rejected: Admin has no socket.io client today and is explicitly request/response-only; admins
already pass every `assert_host_can_use_course`/`game` check and every `authorise_player` check
(GUEST and ADMIN always pass), so they can already host or play by signing into the existing Host
or Player app with the same account. Building a third socket.io client to avoid that one extra
sign-in would be a large, unplanned scope increase for a requirement about access, not UI.

**Persistent sidebar shell for Host vs. lightweight nav off `HomePage`.** Considered giving Host a
persistent `AdminLayout`-style shell once signed in. Rejected: Host's in-game screens
(`GameLayout` and children) are deliberately minimal — big room code, QR panel, nothing else — and
the new CRUD screens are laptop-before-class tasks, not classroom-projector tasks. A lightweight
nav row on `HomePage` only, with dedicated routes underneath, keeps the in-game screens untouched.

**Host game visibility: shared within a course vs. personal ownership.** Considered scoping
`GET .../games` to games the calling host personally created, even within a course they share with
other hosts. Rejected: a course roster is already shared across every host of that course, not
owned by one; making games personally-owned would be an inconsistent access model on the same
`UserCourseAccess` row.

**Host JSON import: included vs. admin-only.** Considered keeping "Import JSON" admin-only to keep
Host's new surface smaller. Included it instead, reusing the same import logic under host auth,
since a host who wants to reuse a colleague's or a previous semester's game file has no other way
to do that once game creation moves to Host as the primary workflow.

## Detailed Implementation

### Backend dependency (proposed contract for Leo — not implemented by this document)

**Schema.** `Game` gains `course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), nullable=False)`
(mirrors `GameSession.course_id`, which already exists). `GameCreate`/`GameUpdate` gain a required
`course_id: int` field (removed from `GameUpdate`'s optionality would break existing edit-only
requests, so keep it optional on update, required on create); `GameResponse` gains `course_id: int`.

**Open item, not decided here:** how existing `Game` rows are backfilled when the migration runs —
nullable-and-legacy vs. backfilled to a placeholder course. Whichever Leo picks, the frontend forms
below assume `course_id` is always present on a `GameResponse` by the time this ships.

**New routes, under `/api/game/*`**, using the same auth dependency shape
`assert_host_can_use_course`/`assert_host_can_use_game` already use (`require_user`, then a check
that passes unconditionally for ADMIN and otherwise requires HOST role on the course in question):

| Route | Mirrors | Notes |
|---|---|---|
| `GET /api/game/courses/{course_id}/roster` | `admin.list_roster` | course must be one the caller HOSTs, or ADMIN |
| `POST /api/game/courses/{course_id}/roster/import` | `admin.import_roster` | same `RosterImportPayload`/`RosterUploadResult` shapes |
| `PATCH /api/game/courses/{course_id}/roster/{entry_id}` | `admin.patch_roster_entry` | same `RosterEntryPatch` shape |
| `GET/POST /api/game/games`, `GET/PUT/DELETE /api/game/games/{id}` | `admin.list_games`/`create_game`/etc. | `course_id` on create/update must be a course the caller HOSTs, or any if ADMIN; **listing returns every game in every course the caller HOSTs** (shared visibility, not personal) |
| `GET/POST /api/game/games/{id}/questions`, `PUT/DELETE .../questions/{id}`, `POST .../reorder` | `admin`'s question routes | same `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` shapes, same `validate_structure` check, scoped via the game's `course_id` |
| `GET /api/game/games/{id}/export` | `admin.export_game` | same `buzzer/game` v1 format |
| `POST /api/game/games/import` | `admin.import_game` | see "Import and `course_id`" below — this is not a byte-identical mirror |
| `GET /api/game/sessions/{id}/report` | `admin.session_report` | session's own host, or ADMIN — same check the existing `.../export` (CSV) route already uses |
| widen `GET /api/game/my-active-sessions` (or a sibling route) to include `COMPLETED` | — | keep the existing `host_user_id = caller` scoping; do not reimplement it |

**Note for Leo:** the six-type `QuestionCreate.validate_structure` check and most of this CRUD
already exists in `admin.py`. Both routers should call the same `services/` functions with
different auth dependencies, not reimplement the checks a third time — `services/CLAUDE.md`
already documents one case of this kind of duplication drifting.

**Import and `course_id`.** `sample_games/*.json` files (T6) are the `buzzer/game` v1 format and
carry no course information — and per T6, version-1 files must keep importing unmodified. So
`course_id` for an import is supplied at import time, not read from the JSON file: both
`POST /admin/games/import` (existing) and the new `POST /api/game/games/import` take `course_id`
as a second `FormData` field alongside the uploaded file (`api.postForm` already sends
`FormData`, so this is one extra `.append()` call on the frontend, not a schema change).

### Frontend — Host (`frontend/host/src/`)

**`lib/api.ts`.** Replace wholesale with a copy of `frontend/admin/src/lib/api.ts` — the two files
were compared directly: admin's is a strict superset (`get`, `post`, `put`, `patch`, `delete`,
`postForm`, `download`) of host's current (`get`, `post`, `delete`). No behavior differs between
the two for the methods they share.

**New pages**, each a copy of its Admin counterpart with two changes: the API paths it calls (per
the table above), and, for `GamesPage.tsx`, the course source for the required course `<select>` —
`GET /game/my-courses` (already used by `HomePage.tsx`), filtered to entries with `role === 'HOST'`
(ADMIN accounts using the Host app see every course, per that endpoint's existing behavior) —
instead of Admin's unfiltered `GET /admin/courses`.
- `pages/GamesPage.tsx` — list/create/edit/delete games, plus "Import JSON" (adds the `course_id`
  form field described above).
- `pages/QuestionEditorPage.tsx` — all six question types, unchanged from Admin's implementation.
- `pages/RosterPage.tsx` — view roster, inline edit, CSV import wizard; course picker restricted to
  the host's own HOST-access courses (same source as `GamesPage.tsx`'s course select).

**`App.tsx`.** Add, inside the existing `RequireAuth`-wrapped route group (alongside `/home`):
```
/games                        -> GamesPage
/games/:gameId/questions      -> QuestionEditorPage
/courses/:courseId/roster     -> RosterPage
```
These are plain routes, not nested under a shell — `GameLayout`'s in-game routes are untouched.

**`HomePage.tsx`.** Add a small nav row at the top (Play / Manage Games / Roster) as plain links to
`/home` (current default view), `/games`, and the host's own course picker into
`/courses/:id/roster` (reuse the existing course-select UI already on `HomePage.tsx` for room
creation, or a simple list if the host has more than one HOST course — exact widget left to
implementation, not load-bearing for the spec). Widen the existing active-sessions section: today
it calls an endpoint scoped to `LOBBY`/`IN_PROGRESS`; once the widened listing lands, also show
`COMPLETED` sessions, each with a Download Summary button
(`api.download('/game/sessions/' + id + '/report')`) and a Download Scores button
(`api.download('/game/sessions/' + id + '/export')` — this endpoint already exists and works
today; only the frontend button is new).

### Frontend — Admin (`frontend/admin/src/`)

**`App.tsx`.** Reorder the `NavLink` list inside `AdminLayout` from today's `Courses, Users, Games,
Guests, Sessions` to `Users, Courses` first (the two tasks T4 names explicitly: account management,
course creation, access grants — access grants live on `UserDetailPage`, under Users), then a
visual break, then `Games, Sessions, Guests` unchanged in function. No route changes.

**`pages/GamesPage.tsx`.** Add a required course `<select>` (from `GET /admin/courses`, which
`UserDetailPage.tsx` already calls elsewhere in this app) to both the create and edit forms, since
`GameCreate`/`GameUpdate` now carry `course_id`.

**`pages/QuestionEditorPage.tsx`.** No change — already handles all six types.

## Known open risks

- **Editor duplication drift.** `QuestionEditorPage.tsx` now exists twice. Every future question
  type (or any bugfix to an existing one) is a two-file change; nothing enforces they stay in sync.
  Accepted as the cost of matching this repo's existing per-app-copy convention.
- **Contract mismatch.** If Leo's actual backend design differs from the routes/shapes proposed
  above (different path prefix, different auth check, different response shape), the Host pages
  and `api.ts` calls in this document need rework before they're accurate. This document should be
  revised once his design is confirmed, before implementation starts.
- **`UserGameAccess` is not addressed by this document.** Today a game grants access to a specific
  user independent of course (`UserGameAccess`, all-or-nothing, no role). Once games are
  course-scoped, it's unclear whether this table stays (for pre-migration games), gets deprecated,
  or coexists — not resolved in the design discussion. This affects Admin's existing
  `UserDetailPage` "Game access" panel, which is out of scope for this document but will need a
  follow-up decision.
- **`course_id` backfill for existing `Game` rows** (including anything imported via
  `sample_games/` before this ships) is Leo's open item, not resolved here. Until it is, "every
  game visible to a host" can't be verified end-to-end.
- **Host's "Manage Games" / "Roster" nav entries have no defined empty state** for a host with zero
  HOST-role courses — noted as a UX detail to resolve during implementation, not a spec blocker.

## Verification

- A host account with `UserCourseAccess.role == HOST` on at least one course can: create a game
  under that course, add one question of each of the six types (including `click_region` via the
  canvas picker), edit and reorder them, import a game JSON file (choosing a course at import
  time), edit that course's roster (inline edit and CSV import), and — after running a session to
  completion — download both the HTML summary and the CSV scores for it.
- The same host, without HOST access to a second course, cannot see or manage that course's games
  or roster (403, not just hidden in the UI) — verify this is enforced server-side, not only
  client-side.
- An ADMIN account retains every action above for every course, unchanged.
- A host with HOST access to a course shared with a second host sees and can edit games that
  second host created in that course (shared visibility, per the agreed design).
- Admin's sidebar shows Users and Courses first; Games/Sessions/Guests remain fully functional
  after the `course_id` field addition to `GamesPage.tsx`'s forms.
- Existing `sample_games/*.json` files (pre-`course_id`) still import cleanly through both the
  existing Admin import flow and the new Host import flow, given a `course_id` selection at import
  time.
