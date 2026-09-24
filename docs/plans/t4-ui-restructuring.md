# T4 — UI Restructuring: Host and Admin Interfaces

> Draft spec, produced by the Elephant design-discussion process for T3/T4. Goldfish-tested
> 2026-09-23 in a fresh session, twice, with a mean-review pass in between; findings from all three
> passes are folded into this revision (see "Goldfish findings addressed in this revision", "Mean
> review findings addressed in this revision" and "Second Goldfish pass" below). All items under
> **"Open decisions for Leo"** (end of "Backend dependency") are decided, and Leo signed off on the
> proposed `/api/game/*` route table on 2026-09-23 (see "What to confirm with Leo before
> implementation") — this document is implementation-ready. Sections below are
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

## Mean review findings addressed in this revision

An adversarial read against source, after all three "Open decisions for Leo" items were settled,
found three real gaps the plan would have shipped with:

1. **`GET /api/game/my-games` was never updated for `UserGameAccess` removal.** It directly queries
   that table (`game.py`'s `my_games`) and is what `HomePage.tsx`'s Play flow uses to list games a
   host can start a room with — dropping the table without touching this route would have broken
   every non-admin host's ability to play any game. Fixed below by retiring `my-games` and pointing
   the Play flow at the same `GET /api/game/games` listing "Manage Games" uses, instead of
   maintaining two routes that return the same set once both are course-scoped.
2. **Admin's existing "Import JSON" flow was never updated for `course_id` becoming required.**
   `admin.import_game` builds `GameCreate(**game_data)` straight from the uploaded (course-less)
   JSON bundle — once `course_id` is required, that throws on every import. The document's own
   "Import and `course_id`" paragraph asserted this already worked via an extra form field, but
   neither the route signature nor `GamesPage.tsx`'s import button (which posts only the file today)
   were ever changed to match. Fixed below.
3. **Verification never tested any of the three decisions this revision made** — backfill
   correctness, placeholder-course access, or that removing `UserGameAccess` doesn't break existing
   flows. Checklist items added below.

## Second Goldfish pass — findings addressed in this revision

A second Goldfish test, run after the mean-review findings above were fixed, re-checked the
`course_id`-required change against every caller of `POST /admin/games` in the repo, not only the
two the mean-review pass already caught (Admin's "Import JSON" button and `my-games`). It found two
more, same root cause:

1. **`tests/integration/conftest.py`'s `game_setup` fixture never supplies `course_id`.** It POSTs
   `{"title", "description"}` to `/api/admin/games` with no `course_id` field, even though it
   already creates a `Course` two lines earlier for room creation. This fixture backs
   `test_game_flow.py`'s single parametrized test, which the `scenarios/`/`engine/` modules drive
   across every question type and edge case — so once `course_id` is required, the entire
   integration suite fails at setup, not just one test. Fixed below: thread the fixture's own
   `course_id` into the game-create call.
2. **`scripts/seed_demo.py`'s `create_game()` never supplies `course_id`.** `main()` creates a
   course (`create_course`) but never passes that id into `create_game()`'s POST body.
   `python scripts/seed_demo.py` is a documented root-`CLAUDE.md` dev command; it would 422 the
   moment this migration ships. Fixed below: `create_game` takes a `course_id` parameter and
   includes it in the POST body.

Both are the same class of bug as mean-review findings 1 and 2 — a required `course_id` breaking a
caller nothing scheduled to update — just found by grepping every `POST .../games` call site in the
repo instead of stopping at the ones already known to be in scope.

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
| `backend/app/models/game.py` | `Game` gains `course_id` (FK `courses.id`); `UserGameAccess` class removed — **Leo's**/**decided**, see items 1–2 |
| `backend/app/schemas/admin.py` | `GameCreate`/`GameUpdate`/`GameResponse` gain `course_id`; `GameAccessGrant` and the `game_access` field on the user-detail response removed — **Leo's**/**decided** |
| `backend/app/routers/admin.py` | `grant_game_access`/`revoke_game_access` routes removed; user-detail handler stops returning `game_access` — **decided**, item 2 |
| `backend/app/services/game_service.py` | `assert_host_can_use_game` rewritten to check the game's own `course_id` against `assert_host_can_use_course` instead of `UserGameAccess` — **decided**, item 2 |
| `frontend/admin/src/pages/UserDetailPage.tsx` | remove the "Game access" grant/revoke panel — **decided**, item 2 |
| new Alembic revision | `course_id` `NOT NULL` on `Game`, backfilled via hybrid inference + placeholder fallback, plus drop `user_game_access` — **decided**, see "Open decisions for Leo," items 1–2 |
| `backend/app/routers/game.py` | new host-scoped routes for roster, game/question CRUD, session report, new `my-sessions` listing endpoint (all statuses); `my-active-sessions`/`ActiveSessionItem` **and** `my-games`/`MyGameItem` removed (both superseded by `GET /api/game/games`); import route gains a `course_id` form field — **Leo's**/**decided**, see items 1–3 and mean-review findings |
| `backend/app/routers/admin.py` (import) | `import_game` gains a `course_id: Annotated[int, Form(...)]` parameter; constructs `GameCreate` with it merged in instead of `GameCreate(**game_data)` alone — **decided**, mean-review finding 2 |
| `frontend/admin/src/pages/GamesPage.tsx` (import) | "Import JSON" flow gains a course selection step before/with the file picker, sent as an extra `FormData` field — **decided**, mean-review finding 2 |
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
| `tests/integration/conftest.py` | `game_setup` fixture passes its own `course_id` in the `POST /admin/games` body — **decided**, second Goldfish-pass finding |
| `scripts/seed_demo.py` | `create_game()` gains a `course_id` parameter, threaded from `create_course()`'s return value — **decided**, second Goldfish-pass finding |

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
| `GET/POST /api/game/games`, `GET/PUT/DELETE /api/game/games/{id}` | `admin.list_games`/`create_game`/etc. | `course_id` on create/update must be a course the caller HOSTs, or any if ADMIN; **listing returns every game in every course the caller HOSTs** (shared visibility, not personal). **Replaces `GET /api/game/my-games`**, removed in this revision (see below) — both the "Manage Games" list and `HomePage.tsx`'s Play-flow game picker source from this one route now |
| `GET/POST /api/game/games/{id}/questions`, `PUT/DELETE .../questions/{id}`, `POST .../reorder` | `admin`'s question routes | same `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` shapes (all six types), same `validate_structure` check, scoped via the game's `course_id` |
| `GET /api/game/games/{id}/export` | `admin.export_game` | same `buzzer/game` v1 format |
| `POST /api/game/games/import` | `admin.import_game` | see "Import and `course_id`" below — this is not a byte-identical mirror |
| `GET /api/game/sessions/{id}/report` | `admin.session_report` | session's own host, or ADMIN — same check the existing `.../export` (CSV) route already uses |
| `GET /api/game/my-sessions` (**new route, replaces `my-active-sessions`**) | loosely `admin.list_sessions` | all statuses (`LOBBY`/`IN_PROGRESS`/`COMPLETED`/`ABANDONED`), newest first, scoped to `host_user_id = caller` (same personal scoping `my-active-sessions` used — see "Session history: course-shared vs. personally scoped" in Alternatives); optional `?status=` filter, mirroring the query param `admin.list_sessions` already supports. |

**Why a new route instead of widening `my-active-sessions` in place — Decided.** The prior draft said
"widen `my-active-sessions` (or a sibling route)," which a Goldfish test flagged as leaving the
actual choice to whoever implements it. Widening it in place would make the name lie (an "active
sessions" endpoint that returns finished ones), and the endpoint had no status filter, so the
frontend needed a change regardless. A new, filterable route avoids the naming problem and gives
`HomePage.tsx` a single call it can slice by status client-side (see "Frontend — Host" below).

**`GET /api/game/my-active-sessions` and its `ActiveSessionItem` schema are removed**, not kept
alongside the new route. Verified by grepping the whole repo: `HomePage.tsx` was its only caller
anywhere (frontend or backend), and this document moves `HomePage.tsx` onto `my-sessions`, so after
that migration nothing would call it. Same reasoning as dropping `UserGameAccess` (item 2 below):
no confirmed second consumer, so no reason to leave a second mechanism running instead of just
replacing it. The one thing this gives up is a purpose-named "just the active ones, no filter needed"
endpoint for some hypothetical future caller — accepted as a minor, speculative cost against the
alternative of permanently dead code.

**`GET /api/game/my-games` and its `MyGameItem` schema are also removed — mean-review finding,
fixed in this revision.** `my_games` (`routers/game.py`) queries `UserGameAccess` directly today; it
was missed when item 2 (below) was decided and would have broken `HomePage.tsx`'s Play-flow game
picker for every non-admin host the moment that table was dropped, since nothing else would answer
"which games can I use" once the old table was gone. Rather than rewrite it to do a course-based
query that would then duplicate `GET /api/game/games`'s own query, `HomePage.tsx` sources its Play
picker from `GET /api/game/games` instead — one route answers both "what can I manage" and "what can
I play," since course-HOST access now means the same thing for both. The two questions could
diverge later (e.g. a game marked not-yet-ready to play but still editable), but nothing in the app
distinguishes them today, so building for that split now would be speculative.

**Note for Leo:** the six-type `QuestionCreate.validate_structure` check and most of this CRUD
already exists in `admin.py`. Both routers should call the same `services/` functions with
different auth dependencies, not reimplement the checks a third time — `services/CLAUDE.md`
already documents one case of this kind of duplication drifting (and, as of this revision, also
documents that `report_service.py` was never updated for `click_region`/`numeric_estimate` — worth
keeping in mind if any new route touches session reports).

**Import and `course_id` — mean-review finding, fixed in this revision.** `sample_games/*.json`
files (T6) are the `buzzer/game` v1 format and carry no course information — and per T6, version-1
files must keep importing unmodified. So `course_id` for an import is supplied at import time, not
read from the JSON file. This needs a real code change on the existing route, not just a new one:
today `admin.import_game` takes only `file` and builds `GameCreate(**game_data)` straight from the
uploaded JSON — with `course_id` required, that throws on every import as soon as the schema change
lands, and nothing before this revision scheduled the fix. Both `POST /admin/games/import`
(existing) and the new `POST /api/game/games/import` need a `course_id: Annotated[int, Form(...)]`
parameter added to the route signature, and `GameCreate` built from the JSON data with `course_id`
merged in (`GameCreate(**{**game_data, "course_id": course_id})`), not the JSON alone. Per the
"Note for Leo" above, this construction logic belongs in one shared `services/` function both
routers call, not copied twice. On the frontend, `api.postForm` already sends `FormData`, so sending
the extra field is one `.append()` call — but `GamesPage.tsx`'s existing "Import JSON" button
(`handleImport`) has no course selection today and needs one added before it can supply it; see
"Frontend — Admin" below.

**The host-scoped import route authorizes the submitted `course_id`, same as every other new
`/api/game/*` route.** Before building the `Game`, `POST /api/game/games/import` runs the submitted
`course_id` through `assert_host_can_use_course` (the same check the "New routes" table above says
every route in this section reuses) — a host can't import a game into a course they don't HOST just
by naming its id in the form field. Admin's mirror (`POST /admin/games/import`) needs no equivalent
check: it's `require_admin`-only, and ADMIN already passes `assert_host_can_use_course`
unconditionally.

#### Open decisions for Leo (this document intentionally does not answer these)

**1. `course_id` backfill strategy for existing `Game` rows — Decided: hybrid inference, placeholder
   fallback.** `course_id` is `NOT NULL` from the migration, populated per `Game` as follows:
   - If the game has at least one `GameSession` and every session's `course_id` agrees, assign that
     course. `GameSession.course_id` is already `NOT NULL` today, so this is a real, existing signal
     — it's just per-session (set from whatever the host passed to `POST /rooms` at room-creation
     time, via `assert_host_can_use_course`/`assert_host_can_use_game`, see `game_service.py`), not a
     stored property of the game itself. Games that were, in practice, always run under one course
     get their real course back for free.
   - Otherwise (zero sessions ever, or sessions that disagree on `course_id`) — fall back to a
     single placeholder `Course` row (e.g. "Legacy / Unassigned") the migration creates.
   - **Why hybrid over plain placeholder:** both give the same hard guarantee (the migration always
     produces a valid `course_id`, so it can't fail no matter what data exists when it runs — the
     deciding factor given the app may be deployed before T4 ships). Plain placeholder pays that
     safety with a real cost: every game landing there is orphaned in the new course-scoped "Manage
     Games" listing (`GET /api/game/games`, scoped to "courses the caller HOSTs") until someone
     grants HOST access to the placeholder course — and granting that broadly leaks visibility across
     every other host's games that also landed there, since they're all bucketed under one course.
     The hybrid keeps the fallback bucket to only the genuinely ambiguous games, minimizing that cost
     without weakening the safety guarantee.
   - **Placeholder course access — Decided: ADMIN-only by default, no automatic grants.** No
     `UserCourseAccess` rows are created on the placeholder course by the migration. ADMIN sees and
     manages everything there already (unconditional-pass checks). A non-admin host who needs to
     manage a game that landed there gets it resolved manually by an admin — either a one-off `HOST`
     grant on the placeholder course, or (preferred) reassigning that specific game's `course_id` to
     its real course and granting the host access there, which actually fixes the ambiguity instead
     of routing around it. Rejected alternative: falling back to the old `UserGameAccess` row
     per-game for placeholder-course games specifically (precise, no cross-host leakage, but bakes a
     permanent "this one course also checks a second, legacy access table" exception into the
     authorization logic — same two-systems-doing-one-job problem this document's Alternatives
     section already argues against elsewhere, plus an undefined behavior for what happens to that
     access once an admin later reassigns the game off the placeholder course). Chosen anyway since
     the fallback bucket is expected to be small by construction, making occasional manual admin
     triage cheaper than a permanent code-level special case.
   - Before implementing: run the query below (or equivalent) against real data to confirm the
     "ambiguous" bucket is actually small — if it isn't, that's also a signal for decision 2 below
     (`UserGameAccess` may need to stay meaningfully alive, not just for a handful of edge cases).
     ```sql
     SELECT
       CASE
         WHEN session_count = 0 THEN 'no sessions'
         WHEN distinct_courses = 1 THEN 'clean — one course'
         ELSE 'ambiguous — spans multiple courses'
       END AS bucket,
       COUNT(*) AS num_games
     FROM (
       SELECT g.id, COUNT(gs.id) AS session_count, COUNT(DISTINCT gs.course_id) AS distinct_courses
       FROM games g
       LEFT JOIN game_sessions gs ON gs.game_id = g.id
       GROUP BY g.id
     ) t
     GROUP BY bucket;
     ```

**2. `UserGameAccess` disposition — Decided: clean removal.** Today a game grants access to a
   specific user independent of course (`UserGameAccess`, all-or-nothing, no role —
   `backend/app/models/CLAUDE.md`); it's a live feature, not dead weight — Admin's `UserDetailPage`
   has a working grant/revoke panel on it (`admin.py`'s `grant_game_access`/`revoke_game_access`,
   `UserDetailPage.tsx`'s "Game access" section). Once every game has a real `course_id` (per item 1
   above), course-based HOST access is a strict superset of what this table does for the ordinary
   case, so: drop the table, remove the grant/revoke routes and schema, remove the panel from
   `UserDetailPage.tsx`. Course-HOST becomes the only access model going forward.
   - **Why not keep it (either scoped-to-legacy or permanently coexisting):** both were rejected as
     the same "two access concepts doing the same job" pattern this document's own Alternatives
     section already argues against elsewhere (see "Host calling `/api/admin/*` directly..."), and
     "scoped to legacy games only" doesn't actually stay simple — after the backfill migration every
     game has a `course_id`, so there's no growing "legacy" set to scope it to, just a fixed
     historical one; the grant/revoke panel would keep working in the UI while silently doing nothing
     for any game created afterward, which is more confusing than removing it outright.
   - **Known risk, accepted rather than resolved:** this does remove real functionality — the ability
     to hand one specific person access to one specific game without making them a HOST of the whole
     course (e.g. a guest instructor covering a single review session). If that need resurfaces, it's
     a new, intentionally-designed feature, not a preserved artifact of the old model. Accepted
     because there's no confirmed instance of this being used in anger today, and the app hasn't
     launched yet — the cost of being wrong is low right now, unlike after real courses depend on it.
   - **Concrete follow-on:** `assert_host_can_use_game` (`game_service.py`) currently checks
     `UserGameAccess` directly and has to change once the table's gone — the natural replacement is
     to look up the game's own `course_id` and delegate to `assert_host_can_use_course`, i.e. "can
     you use this game" becomes "are you a HOST of this game's course," nothing else. Worth noting
     for whoever implements this: `POST /rooms` (`RoomCreateRequest`) currently takes `course_id` as
     an independently-supplied field, separate from the game's own `course_id`, so nothing today stops
     a mismatched pair being submitted — that inconsistency predates this document and isn't resolved
     here, but it becomes more visible once `Game.course_id` exists as the source of truth.

**3. `my-sessions` route shape — Decided: new route, `?status=` filter, `my-active-sessions` removed
   outright** (not widened in place, not kept alongside). See "Proposed contract" above for the full
   reasoning and the repo-wide grep confirming `HomePage.tsx` was the only caller of the old route.

All three items in this section are now decided. Nothing under "Backend dependency" is blocking
implementation anymore — the remaining step before code is Leo's sign-off on the proposed
`/api/game/*` route table itself (paths, auth dependency reuse, shapes), not a design choice this
document was leaving open.

### Frontend — Host (`frontend/host/src/`)

**`lib/api.ts`.** Replace wholesale with a copy of `frontend/admin/src/lib/api.ts` — the two files
were compared directly: admin's is a strict superset (`get`, `post`, `put`, `patch`, `delete`,
`postForm`, `download`) of host's current (`get`, `post`, `delete`). No behavior differs between
the two for the methods they share.

**New pages**, each a copy of its Admin counterpart with two changes: the API paths it calls (per
the table above), and, for `GamesPage.tsx`, the course source for the required course `<select>` —
`GET /game/my-courses` (already used by `HomePage.tsx`) instead of Admin's unfiltered
`GET /admin/courses`. No client-side role filter is needed on top of it: `my_courses`
(`routers/game.py`) already returns only `role: 'HOST'` rows for a USER (its own query has
`WHERE UserCourseAccess.role == "HOST"`) and synthesizes `role: 'HOST'` on every row for an ADMIN,
so every course this endpoint returns is already a course the caller may use in this picker.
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

**Play-flow game picker: switch from `GET /game/my-games` to `GET /game/my-sessions`'s sibling,
`GET /game/games` — mean-review finding, fixed in this revision.** `HomePage.tsx` currently loads
`/game/my-games` on mount to populate the room-creation game dropdown; that route is removed
alongside `UserGameAccess` (see "Proposed contract" above), so this call is repointed at
`GET /api/game/games` instead — the same route `pages/GamesPage.tsx` uses for "Manage Games." One
extra field (`course_id`) is present on each item that the dropdown doesn't need to show.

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

**`pages/GamesPage.tsx`'s "Import JSON" flow — mean-review finding, fixed in this revision.**
`handleImport` today reads a file and posts it alone to `/admin/games/import`; add a course
selection step (the same `<select>` added to the create/edit forms above) before the file picker is
usable, and include `course_id` in the `FormData` alongside the file — matching the backend change
in "Import and `course_id`" above.

**`pages/QuestionEditorPage.tsx`.** No change — already handles all six types.

## Known open risks

- **Editor duplication drift.** `QuestionEditorPage.tsx` now exists twice. Every future question
  type (or any bugfix to an existing one) is a two-file change; nothing enforces they stay in sync.
  Accepted as the cost of matching this repo's existing per-app-copy convention.
- **Contract mismatch.** If Leo's actual backend design differs from the routes/shapes proposed
  above (different path prefix, different auth check, different response shape), the Host pages
  and `api.ts` calls in this document need rework before they're accurate. This document should be
  revised once his design is confirmed, before implementation starts.
- **All three items under "Open decisions for Leo" are decided, and the route table is signed
  off** (`course_id` backfill, `UserGameAccess` disposition, `my-sessions` route shape, and the
  `/api/game/*` contract itself — see "What to confirm with Leo before implementation"). No
  pre-implementation step remains.
- **`UserGameAccess` removal drops real functionality**, not just legacy plumbing: the ability to
  grant one person access to a single game without HOST-ing the whole course. Accepted as a
  reasonable bet pre-launch (see item 2's "Known risk" note), but worth knowing if it turns out
  someone actually relied on it.
- **`my-active-sessions` removal** is low-risk but not zero-risk: it's based on a repo-wide grep
  finding one caller, not a guarantee nothing external (a script outside this repo, a saved browser
  bookmark hitting the API directly) ever depended on it.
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
- **Backfill correctness (item 1):** a pre-migration game whose sessions all agree on one course
  ends up with that course's real `course_id`, not the placeholder; a game with no sessions, or
  sessions spanning more than one course, ends up on the placeholder course instead. Run the query
  in "Open decisions for Leo," item 1, before and after the migration to confirm the bucket sizes
  match expectations.
- **Placeholder-course access (item 1):** a non-admin host cannot see or manage the placeholder
  course or any game on it by default; an ADMIN can, without any extra grant.
- **`UserGameAccess` removal does not regress the Play flow (item 2, mean-review finding 1):** a
  non-admin host who could see and play a given game before this change can still see and play that
  same game afterward, via `GET /api/game/games` — not just via Admin/ADMIN accounts.
- **Admin's "Import JSON" still works after `course_id` becomes required (mean-review finding 2):**
  importing a `sample_games/*.json` file through `GamesPage.tsx` succeeds end-to-end, including the
  new course-selection step, not just a 422 from `GameCreate`.
- **`my-sessions` reflects pre-existing session data correctly (item 3):** a session that was
  already `COMPLETED` before this change ships appears in the new list with Download/Delete actions,
  not just sessions completed after the migration.
- **Existing tooling still works after `course_id` becomes required (second Goldfish-pass finding):**
  `pytest` (the full integration suite) and `python scripts/seed_demo.py` both run clean against a
  migrated database — neither 422s on game creation.
- **Host-scoped import respects course access (import-route auth clarification):** a host who HOSTs
  course A cannot import a game JSON file into course B by submitting B's `course_id` on
  `POST /api/game/games/import` (403, not a silently-created game under B).

## What to confirm with Leo before implementation

1. ~~`course_id` backfill strategy~~ — **decided**: hybrid inference from `GameSession.course_id`
   history, placeholder fallback for anything ambiguous; placeholder course is ADMIN-only, no
   automatic grants. See "Open decisions for Leo," item 1.
2. ~~`UserGameAccess` disposition~~ — **decided**: clean removal — table dropped, grant/revoke
   routes and the `UserDetailPage` panel removed, `assert_host_can_use_game` rewritten to check the
   game's own course instead. See "Open decisions for Leo," item 2.
3. ~~`my-sessions` route shape~~ — **decided**: new route with `?status=` filter, `my-active-sessions`
   removed outright (verified: `HomePage.tsx` was its only caller repo-wide). See item 3.
4. ~~Sign-off on the proposed `/api/game/*` route table~~ — **signed off by Leo, 2026-09-23**: the
   route table in "Proposed contract" (paths, auth dependency reuse, request/response shapes) is
   approved as written, no counter-proposal.

All four items are now settled. Nothing in this document is still waiting on Leo — "Frontend —
Host" and "Frontend — Admin," the backend contract, and the two second-Goldfish-pass fixes
(`tests/integration/conftest.py`, `scripts/seed_demo.py`) are all ready to implement as specified.
