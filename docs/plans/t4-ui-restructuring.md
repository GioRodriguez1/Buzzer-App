# T4 — UI Restructuring: Host and Admin Interfaces

> Draft spec, produced by the Elephant design-discussion process for T3/T4. Goldfish-tested
> 2026-09-23 in a fresh session; findings are folded into this revision (see "Goldfish findings
> addressed in this revision" below). No implementation should start from this document until the
> three items under **"Open decisions for Leo"** (end of "Backend dependency") are confirmed —
> everything under "Frontend" below assumes they land as proposed there. Sections below are
> explicitly labeled **Confirmed** (verified against source, not Leo's call), **Proposed — needs
> Leo's approval** (this document's suggested backend contract), or **Open decision for Leo**
> (a choice this document deliberately does not make).

## Goldfish findings addressed in this revision

A Goldfish test on the prior draft surfaced one factual error and several unresolved gaps:

1. **Six question types — re-verified against source, not just against context docs.** The prior
   draft's "T7 already merged, six types including click_region" claim was checked directly against
   `backend/app/schemas/admin.py` and `frontend/admin/src/pages/QuestionEditorPage.tsx` (not just
   against the `CLAUDE.md` context files, which were themselves stale — see below). It holds, and
   the sixth type is `numeric_estimate`, not previously named in this document: the six are
   `multiple_choice`, `true_false`, `fill_in_the_blank`, `multi_select`, `click_region` and
   `numeric_estimate`. The stale `CLAUDE.md` files this uncovered
   (`backend/app/schemas/CLAUDE.md`, `backend/app/services/CLAUDE.md`,
   `frontend/admin/src/pages/CLAUDE.md`, `frontend/host/src/CLAUDE.md`,
   `frontend/host/src/pages/CLAUDE.md`) have been refreshed in this same revision, per
   `.claude/rules/context-sync.md`.
2. **Backend contract** was previously one undifferentiated "proposed, ask Leo" block. Split below
   into what's confirmed by reading the code, what this document proposes and needs his sign-off,
   and what is explicitly his decision to make (backfill strategy, `UserGameAccess`, and the new
   session-listing endpoint shape).
3. **Completed-session listing** now has a concrete proposed shape (a new endpoint, not a widened
   existing one) and a defined action set per session status — see "Frontend — Admin... Host" below.
4. **Why sessions are personally-scoped while games/roster are course-shared** is now stated
   explicitly in Alternatives, instead of left implicit.
5. **`UserGameAccess`** is still not resolved (it can't be, without Leo), but is now an explicit,
   named item in "Open decisions for Leo" with options laid out, instead of a paragraph under
   "Known open risks" with no owner or next step.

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
1. **T7 is already merged — confirmed by reading the source directly** (not inferred from context
   docs, which had gone stale — see "Goldfish findings" above). Admin's `QuestionEditorPage.tsx`
   (1095 lines, confirmed) already authors all six question types: `multiple_choice`, `true_false`,
   `fill_in_the_blank`, `multi_select`, `click_region` (the canvas target-picker) and
   `numeric_estimate` (tolerance-based scoring, added alongside click_region in T7). Whatever Host
   gets for question authoring has to carry all six, not four. Both new types are also fully wired
   through live gameplay (`websocket/gateway.py`'s `_answer_reveal`, `services/game_service.py`'s
   `score_tiered_distance` / `bucket_click_region`, and the Host app's results/game-over screens) —
   the one place T7 did **not** reach is `services/report_service.py`, whose HTML session report
   still has no chart or badge for `click_region` or `numeric_estimate` (same gap it already has for
   `multi_select`). That's a pre-existing gap outside T4's scope, not something this document
   introduces, but worth knowing before anyone assumes the downloadable session report covers all
   six types — it doesn't, for three of them.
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
| `backend/app/routers/game.py` | new host-scoped routes for roster, game/question CRUD, session report, new `my-sessions` listing endpoint (all statuses, replaces `HomePage`'s use of `my-active-sessions`) — **Leo's**, proposed below |
| `frontend/admin/src/App.tsx` | reorder sidebar `NavLink`s: Users, Courses first; Games, Sessions, Guests after a visual break |
| `frontend/admin/src/pages/GamesPage.tsx` | add a required course `<select>` (from `GET /admin/courses`) to the create and edit forms |
| `frontend/admin/src/pages/QuestionEditorPage.tsx` | no functional change (six types already implemented) |
| `frontend/host/src/lib/api.ts` | replace with a copy of `frontend/admin/src/lib/api.ts` (adds `put`, `patch`, `postForm`, `download` — host currently only has `get`/`post`/`delete`) |
| `frontend/host/src/pages/GamesPage.tsx` (new) | copy of `frontend/admin/src/pages/GamesPage.tsx` (248 lines), repointed at the new host routes, course `<select>` sourced from `/game/my-courses` |
| `frontend/host/src/pages/QuestionEditorPage.tsx` (new) | copy of `frontend/admin/src/pages/QuestionEditorPage.tsx` (1095 lines), repointed at the new host routes, all six question types carried over unchanged |
| `frontend/host/src/pages/RosterPage.tsx` (new) | copy of `frontend/admin/src/pages/RosterPage.tsx` (590 lines), repointed at the new host roster routes, course picker restricted to the host's own HOST-access courses |
| `frontend/host/src/pages/HomePage.tsx` | add a top nav row (Play / Manage Games / Roster); switch the session list from `GET /game/my-active-sessions` to the new `GET /game/my-sessions` (all statuses), and render a different action set per status — see "Frontend — Host" below |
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

**Session history: course-shared vs. personally scoped (why the split with games/roster is
deliberate).** Games and the course roster are *configuration*: every host of a course teaches the
same class from the same question set and the same live student list, so sharing them within the
course is what makes co-teaching workable — a host who didn't happen to author a game still needs
to run it. A **session** is a specific run of a game, on one date, with real per-student scores
attached (`SessionScore` rows, `answer_time_ms`, individual answers). That's a record of one
host's own class meeting, not shared course configuration, and score data is the kind of
per-student performance record that shouldn't be casually visible to every other host of the
course by default — only to the host who ran it, or an ADMIN. This also matches what
`game_service`/`routers/game.py` already do everywhere else: `GET /my-active-sessions` filters on
`host_user_id = caller`, not on course access. The new `my-sessions` listing below keeps that same
scoping — widening it to course-shared visibility was never proposed and isn't part of this
document.

**Host JSON import: included vs. admin-only.** Considered keeping "Import JSON" admin-only to keep
Host's new surface smaller. Included it instead, reusing the same import logic under host auth,
since a host who wants to reuse a colleague's or a previous semester's game file has no other way
to do that once game creation moves to Host as the primary workflow.

## Detailed Implementation

### Backend dependency

Nothing in this section is implemented by this document. It is split into three tiers: facts
**confirmed** by reading the current backend source (not Leo's call — they're settled), a
**proposed contract** this document suggests and needs his sign-off on, and named **open
decisions** that are entirely his call, where this document deliberately stops short of picking an
answer.

#### Confirmed (verified against source, no decision needed)

- `Game` currently has no `course_id` column; `GameSession.course_id` already exists and is
  `NOT NULL` with no `ondelete` (`backend/app/models/CLAUDE.md`).
- The six-type `QuestionCreate.validate_structure` check, and the `admin.py` CRUD it gates, already
  exist and already cover `click_region` and `numeric_estimate` (see "Two facts" above) —
  extending host-scoped routes to them is not new validation work, just new auth wiring.
- `assert_host_can_use_course` / `assert_host_can_use_game` (in `game_service.py`) already implement
  exactly the "ADMIN passes unconditionally, USER needs HOST access" check this proposal wants to
  reuse for every new route below — this is existing code, not something Leo has to build from
  scratch.
- `GET /api/game/my-active-sessions` today filters strictly to `LOBBY`/`IN_PROGRESS` and scopes on
  `host_user_id = caller`; nothing currently returns a host's `COMPLETED` sessions.

#### Proposed contract — needs Leo's approval

**Schema.** `Game` gains `course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), nullable=False)`
(mirrors `GameSession.course_id`, which already exists). `GameCreate`/`GameUpdate` gain a required
`course_id: int` field (removed from `GameUpdate`'s optionality would break existing edit-only
requests, so keep it optional on update, required on create); `GameResponse` gains `course_id: int`.

**New routes, under `/api/game/*`**, using the same auth dependency shape
`assert_host_can_use_course`/`assert_host_can_use_game` already use (`require_user`, then a check
that passes unconditionally for ADMIN and otherwise requires HOST role on the course in question):

| Route | Mirrors | Notes |
|---|---|---|
| `GET /api/game/courses/{course_id}/roster` | `admin.list_roster` | course must be one the caller HOSTs, or ADMIN |
| `POST /api/game/courses/{course_id}/roster/import` | `admin.import_roster` | same `RosterImportPayload`/`RosterUploadResult` shapes |
| `PATCH /api/game/courses/{course_id}/roster/{entry_id}` | `admin.patch_roster_entry` | same `RosterEntryPatch` shape |
| `GET/POST /api/game/games`, `GET/PUT/DELETE /api/game/games/{id}` | `admin.list_games`/`create_game`/etc. | `course_id` on create/update must be a course the caller HOSTs, or any if ADMIN; **listing returns every game in every course the caller HOSTs** (shared visibility, not personal) |
| `GET/POST /api/game/games/{id}/questions`, `PUT/DELETE .../questions/{id}`, `POST .../reorder` | `admin`'s question routes | same `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` shapes (all six types), same `validate_structure` check, scoped via the game's `course_id` |
| `GET /api/game/games/{id}/export` | `admin.export_game` | same `buzzer/game` v1 format |
| `POST /api/game/games/import` | `admin.import_game` | see "Import and `course_id`" below — this is not a byte-identical mirror |
| `GET /api/game/sessions/{id}/report` | `admin.session_report` | session's own host, or ADMIN — same check the existing `.../export` (CSV) route already uses |
| `GET /api/game/my-sessions` (**new route, not a widening of `my-active-sessions`**) | loosely `admin.list_sessions` | all statuses (`LOBBY`/`IN_PROGRESS`/`COMPLETED`/`ABANDONED`), newest first, scoped to `host_user_id = caller` (same personal scoping `my-active-sessions` already uses — see "Session history: course-shared vs. personally scoped" in Alternatives); optional `?status=` filter, mirroring the query param `admin.list_sessions` already supports. `GET /api/game/my-active-sessions` is left unchanged (still `LOBBY`/`IN_PROGRESS` only) — nothing else in the codebase calls it besides `HomePage.tsx`, which this document moves onto the new route, but removing the old one is out of scope here; that's Leo's call if he'd rather deprecate it than keep both. |

**Why a new route instead of widening `my-active-sessions` in place:** the prior draft said "widen
`my-active-sessions` (or a sibling route)," which a Goldfish test flagged as leaving the actual
choice to whoever implements it. Widening it in place would make the name lie (an "active sessions"
endpoint that returns finished ones), and the endpoint has no status filter today, so the frontend
would have no way to ask for just the live ones without a change anyway. A new, filterable route
avoids the naming problem and gives `HomePage.tsx` a single call it can slice by status client-side
(see "Frontend — Host" below for exactly which actions render per status).

**Note for Leo:** the six-type `QuestionCreate.validate_structure` check and most of this CRUD
already exists in `admin.py`. Both routers should call the same `services/` functions with
different auth dependencies, not reimplement the checks a third time — `services/CLAUDE.md`
already documents one case of this kind of duplication drifting (and, as of this revision, also
documents that `report_service.py` was never updated for `click_region`/`numeric_estimate` — worth
keeping in mind if any new route touches session reports).

**Import and `course_id`.** `sample_games/*.json` files (T6) are the `buzzer/game` v1 format and
carry no course information — and per T6, version-1 files must keep importing unmodified. So
`course_id` for an import is supplied at import time, not read from the JSON file: both
`POST /admin/games/import` (existing) and the new `POST /api/game/games/import` take `course_id`
as a second `FormData` field alongside the uploaded file (`api.postForm` already sends
`FormData`, so this is one extra `.append()` call on the frontend, not a schema change).

#### Open decisions for Leo (this document intentionally does not answer these)

**1. `course_id` backfill strategy for existing `Game` rows.** Two options, not decided here:
   - *Nullable-and-legacy*: `course_id` stays nullable at the DB level for pre-migration rows; the
     API-level "required on create" is enforced only in `GameCreate`, not the column itself.
     Simpler migration, but every reader of `Game.course_id` (including the new routes' "games in
     courses the caller HOSTs" listing) has to handle `None`.
   - *Backfilled to a placeholder course*: migration creates a "Legacy" or "Unassigned" `Course` row
     and points every existing `Game` at it; the column can then be `NOT NULL` as designed. Simpler
     for every downstream reader, but changes what existing games look like in the UI (they'd all
     show under one placeholder course) and needs a decision about who can see/host that placeholder
     course.
   - **Why this document can't pick:** it changes the DB schema and migration Leo owns, and it
     changes what "every game visible to a host" means for pre-migration data — both outside this
     document's authority. Whichever Leo picks, the frontend forms in "Frontend — Host/Admin" below
     assume `course_id` is present (non-null) on every `GameResponse` the frontend actually
     renders — if he picks nullable-and-legacy, that assumption needs revisiting before
     implementation, not after.

**2. `UserGameAccess` disposition.** Today a game grants access to a specific user independent of
   course (`UserGameAccess`, all-or-nothing, no role — `backend/app/models/CLAUDE.md`). Once games
   are course-scoped, three options, not decided here:
   - *Keep it, scoped to pre-migration games only*: legacy games keep working exactly as before
     through `UserGameAccess`; new course-scoped games ignore it entirely. Least migration work, but
     leaves two parallel access models live indefinitely.
   - *Deprecate it once backfill assigns every game a course*: after backfill, course-based HOST
     access is a strict superset of what `UserGameAccess` was doing, so it could be dropped (with a
     migration to remove the table/its grants). Cleanest end state, but is a breaking change for
     anything the admin `UserDetailPage` "Game access" panel currently depends on, and depends on
     which backfill option (above) Leo picks.
   - *Keep both, permanently coexisting*: a user has access if either `UserGameAccess` grants it or
     they HOST the game's course. Most backward-compatible, but is exactly the "two access concepts
     doing the same job" pattern this document's own Alternatives section (see "Host calling
     `/api/admin/*` directly...") already argues against elsewhere.
   - **Why this document can't pick:** it's a data-model and migration decision (does the table stay,
     get migrated, get dropped), and it directly affects Admin's existing `UserDetailPage`, which is
     out of scope for this document. Flagged here, with an owner (Leo) and options, instead of left
     as an unowned paragraph under "Known open risks" as in the prior draft.

**3. Whether the `my-sessions` route design above (new route, `?status=` filter, `my-active-sessions`
   left as-is) is acceptable, or whether he'd rather fold this into `my-active-sessions` with a
   parameter, or deprecate/remove `my-active-sessions` outright.** This document proposes the new
   route because it's the frontend-side design that was missing (see "Frontend — Host" below), but
   the actual route naming and whether an old route gets removed is Leo's router to maintain.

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
implementation, not load-bearing for the spec).

**Session list: switch from `GET /game/my-active-sessions` to the new `GET /game/my-sessions`**
(see "Backend dependency" above), fetched once with no status filter and rendered as a single list
sorted newest-first (matching the new route's ordering), with the action set below decided purely
by each row's own `status` — no separate section per status, no second API call:

| Status | Actions shown | Not shown | Why |
|---|---|---|---|
| `LOBBY`, `IN_PROGRESS` | Rejoin, Delete (two-step confirm) | Download Summary, Download Scores | Unchanged from today's behavior — a live session has no finished report or final scores yet. |
| `COMPLETED` | Download Summary (`api.download('/game/sessions/' + id + '/report')`), Download Scores (`api.download('/game/sessions/' + id + '/export')` — both endpoints already exist and work today; only these two frontend buttons are new), Delete | Rejoin | Rejoining a finished game isn't meaningful; Delete stays available since a host may want to clear old sessions, matching `SessionsPage.tsx`'s existing admin behavior for the same statuses. |
| `ABANDONED` | *(deliberately out of scope for T4 — see below)* | | |

**`ABANDONED` sessions are excluded from this list**, matching today's `my-active-sessions`
behavior exactly (it already excludes them) — this document only adds `COMPLETED`, per the original
ask ("session summary + score downloads"). An abandoned session has no game-over summary and
possibly-partial scores, so a Download button for it isn't obviously useful, and whether hosts
should even see/delete stale abandoned rooms from this list is a product question this document
doesn't attempt to answer. If that's wanted later, it's a one-line addition to the status column
above, not a design change.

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
- **The three items under "Open decisions for Leo"** (backend dependency section) — `course_id`
  backfill, `UserGameAccess` disposition, and the `my-sessions` route shape — are still open. See
  that section for the options and why this document doesn't pick between them; don't duplicate
  that discussion here.
- **`report_service.py`'s HTML session report has no chart/badge for `click_region`,
  `numeric_estimate` or `multi_select`** (see "Two facts" above) — pre-existing, not caused by T4,
  but relevant to the Verification checklist below: downloading a Summary for a session with those
  question types will produce a report with gaps in it, by design of the existing code, not a T4
  regression.
- **Host's "Manage Games" / "Roster" nav entries have no defined empty state** for a host with zero
  HOST-role courses — noted as a UX detail to resolve during implementation, not a spec blocker.

## Verification

- A host account with `UserCourseAccess.role == HOST` on at least one course can: create a game
  under that course, add one question of each of the six types (`multiple_choice`, `true_false`,
  `fill_in_the_blank`, `multi_select`, `click_region` via the canvas picker, and `numeric_estimate`),
  edit and reorder them, import a game JSON file (choosing a course at import time), edit that
  course's roster (inline edit and CSV import), and — after running a session to completion —
  download both the HTML summary and the CSV scores for it.
- The same host, without HOST access to a second course, cannot see or manage that course's games
  or roster (403, not just hidden in the UI) — verify this is enforced server-side, not only
  client-side.
- An ADMIN account retains every action above for every course, unchanged.
- A host with HOST access to a course shared with a second host sees and can edit games that
  second host created in that course (shared visibility, per the agreed design) — but does **not**
  see that second host's sessions on their own `HomePage.tsx` list (personally scoped, per "Session
  history: course-shared vs. personally scoped" in Alternatives).
- On `HomePage.tsx`, a session's action set matches the table in "Frontend — Host" exactly:
  Rejoin/Delete for `LOBBY`/`IN_PROGRESS`, Download Summary/Download Scores/Delete for `COMPLETED`,
  and `ABANDONED` sessions don't appear in the list at all.
- Admin's sidebar shows Users and Courses first; Games/Sessions/Guests remain fully functional
  after the `course_id` field addition to `GamesPage.tsx`'s forms.
- Existing `sample_games/*.json` files (pre-`course_id`) still import cleanly through both the
  existing Admin import flow and the new Host import flow, given a `course_id` selection at import
  time.

## What to confirm with Leo before implementation

In order, since 1 and 2 change what the other proposed routes and frontend assumptions mean:

1. **`course_id` backfill strategy** for existing `Game` rows (nullable-and-legacy vs. backfilled to
   a placeholder course) — see "Open decisions for Leo," item 1.
2. **`UserGameAccess` disposition** once games are course-scoped (keep for legacy games only,
   deprecate after backfill, or permanently coexist) — item 2.
3. **Sign-off on the proposed `/api/game/*` route table** in "Proposed contract" (paths, auth
   dependency reuse, request/response shapes) — or his counter-proposal if he'd rather shape it
   differently.
4. **The `my-sessions` endpoint specifically**: new route vs. widening `my-active-sessions` vs.
   deprecating it — item 3. This is the one piece of the contract with a concrete alternative
   already written up here (see "Why a new route instead of widening `my-active-sessions` in
   place"), so it's worth flagging as a specific yes/no rather than folding it into the general
   route sign-off in (3).

Everything under "Frontend — Host" and "Frontend — Admin" is otherwise ready to implement once
those four are settled; none of the frontend decisions in this revision (the `my-sessions` action
table, the shared-vs-personal rationale, the six confirmed question types) are waiting on Leo.
