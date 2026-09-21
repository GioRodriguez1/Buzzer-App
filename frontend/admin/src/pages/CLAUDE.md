# frontend/admin/src/pages/

## Purpose

Route-level screens for the Admin app: a management UI for courses and rosters, users and guests,
games and their questions, and past game sessions. Every page is a flat file in this directory
(no subdirectories). Routes, the sidebar, and the auth gate are in `../App.tsx`, not here.

Unlike the Host and Player apps, none of these pages use sockets. They all talk to the backend
through `api` (`../lib/api`), mostly under `/admin/...` paths.

## Contents

| File | Route | What it does |
|---|---|---|
| `LoginPage.tsx` | `/login` | Username/password form. `POST /auth/login`, stores `access_token` in `localStorage['token']`, navigates to `/courses`. No SSO option, and no role check on the client. |
| `CoursesPage.tsx` | `/courses` | Lists courses (`GET /admin/courses`). Inline create form (`POST /admin/courses`, name + semester) and edit form (`PUT /admin/courses/<id>`). Each row has an Edit button and a Roster button that navigates to `/courses/<id>/roster`. |
| `RosterPage.tsx` | `/courses/:courseId/roster` | Course roster. Lists entries (`GET /admin/courses/<id>/roster`) split into active/inactive counts, with inline row edit (`PATCH /admin/courses/<id>/roster/<entryId>`: netid, full_name, email, is_active). Also a CSV import wizard: file is parsed **in the browser** (`parseCSV`), columns are auto-detected (recognizes Canvas-style headers such as "SIS Login ID" and "Student"), the user can adjust column mapping and three options (skip row 2, strip `@domain` from netid, "Last, First" name reversal; `mapRow` applies these and lowercases netid/email), previews the first 3 mapped rows, then `POST /admin/courses/<id>/roster/import` with `{rows}`. Shows a result banner with imported/updated/deactivated counts and any errors from the server. |
| `UsersPage.tsx` | `/users` | Lists users (`GET /admin/users`) showing name, username or netid, role badge, email. Form to create a local account (`POST /admin/users`: username, display_name, password, optional email). Clicking a row navigates to `/users/<id>`. |
| `UserDetailPage.tsx` | `/users/:userId` | One user. Loads the user plus all courses and games (`GET /admin/users/<id>`, `/admin/courses`, `/admin/games`). Edit form (`PUT /admin/users/<id>`, only sends changed fields; username/password fields only shown for users with a `username`; role select `USER`/`ADMIN`). Delete button (hidden for `ADMIN` users) then back to `/users`. **Course access**: list with revoke (`DELETE .../course-access/<courseId>`), and an "Add Courses" checklist panel with a HOST/PLAYER toggle per course (`POST .../course-access`). **Game access**: same pattern with `.../game-access` (no role). |
| `GuestsPage.tsx` | `/guests` | Lists guest users (`GET /admin/users/guests`). Merge form (`POST /admin/users/merge-guest` with `guest_user_id` and `target_netid`); a row's "Use ID" button fills in the guest ID. Delete guest (`DELETE /admin/users/<id>`) after a `confirm()`. |
| `GamesPage.tsx` | `/games` | Lists games (`GET /admin/games`). Create form (`POST /admin/games`: title, description, max_players default 150) and edit form (`PUT /admin/games/<id>`). "Import JSON" uploads a `.json` file (`api.postForm` to `/admin/games/import`) and then navigates to that game's questions. Each row: Edit, Questions (`/games/<id>/questions`), Delete (`DELETE /admin/games/<id>` after `confirm()`). |
| `QuestionEditorPage.tsx` | `/games/:gameId/questions` | Question editor for one game (`GET /admin/games/<id>` and `/questions`). Add (`POST`), edit (`PUT .../questions/<id>`), delete, reorder with up/down arrows (`POST .../questions/reorder` with `{order: [ids]}`), and "Export JSON" (`api.download` of `/admin/games/<id>/export`). Contains an in-file `QuestionForm` component and helpers (`buildMcPayload`, `buildTfPayload`, `buildMsPayload`, `buildFibPayload`, `questionToForm`, `formToPayload`) that convert between the form state and the `config` / `answer_data` shapes for the four question types (multiple choice, true/false, fill in the blank, multi-select) and two grading types (ACCURACY, COMPLETENESS). |
| `SessionsPage.tsx` | `/sessions` | Lists past and current sessions (`GET /admin/sessions`, optional `?status=` from a filter tab: All/In Progress/Completed/Lobby/Abandoned). Per session: **Report** (`api.download` of `/admin/sessions/<id>/report`, tooltip says standalone HTML report), **Export** panel (Canvas Gradebook or Raw CSV, with assignment name/ID, SIS domain default `wisc.edu`, roster-only and per-question toggles, sent as query params to `/admin/sessions/<id>/export`), and Delete with two-step confirm (`DELETE /game/sessions/<id>`, the same endpoint the Host app uses). |

## How it fits in

- `../App.tsx` mounts `/login` outside the auth gate, and every other page inside `RequireAdmin` (checks only that `localStorage['token']` exists) and `AdminLayout` (sidebar with Courses, Users, Games, Guests, Sessions links plus Logout). Unknown paths redirect to `/courses`. `RosterPage`, `UserDetailPage` and `QuestionEditorPage` have no sidebar link; they are reached from the list pages.
- Navigation between pages: Courses → Roster; Users → UserDetail; Games → QuestionEditor (also after JSON import). Guests and Sessions are standalone.
- Shared imports: `../lib/api` (`get`, `post`, `put`, `patch`, `delete`, `postForm`, `download`), and `../components/ui/` (`Button`, `Card*`, `Input`). Icons come from `lucide-react`.
- Nearly all pages follow the same pattern: local `useState` for data/loading/error/form state, a `load()` on mount (and re-run after each write), and errors shown as one red line at the top. Nothing is shared between pages except `api` and UI primitives; types like `Course` and `Game` are re-declared per file.

## Gotchas

- **Literal `\u` escapes in JSX text/attributes.** In `GamesPage.tsx:207`, `GuestsPage.tsx:98`, `UsersPage.tsx:96`, `QuestionEditorPage.tsx:604`, `:703`, `:741` and `:226`, the source text contains backslash escapes such as `Loading\u2026`, `s \u00b7`, `(\u00b1` and `placeholder="Question text\u2026"`. They sit in JSX text or an attribute string, not inside `{'...'}` or a template literal. Per JSX rules those are not processed as escapes, so I expect the browser to show the literal characters (a backslash followed by `u2026`, etc.) instead of the ellipsis, middle dot or plus/minus sign. I read this from the code and did not open the app to confirm. In contrast, the same escapes inside JS strings elsewhere (e.g. button labels like `'Creating\u2026'`, and `UserDetailPage`) are valid.
- **No role check on the client.** `LoginPage` accepts any successful login, and `RequireAdmin` only tests for a token's presence. Whether non-admin users are blocked from `/admin/*` endpoints is decided by the backend, which I have not read.
- **Two conventions for answer data in `QuestionEditorPage`.** Multiple choice, true/false and multi-select use `answer_points` (snake_case); fill-in-the-blank uses `acceptedAnswers`, `answerPoints`, `editDistance` (camelCase). This matches how the code reads and writes them; I can't tell from here whether the backend expects exactly this.
- **`points_value` is computed on the client** in `formToPayload`: for COMPLETENESS it's the typed value; for ACCURACY it's the highest option/answer points (multiple choice, true/false, fill in the blank) or the sum of positive points (multi-select).
- **COMPLETENESS questions** hide the per-answer points inputs for true/false and fill-in-the-blank, but `formToPayload` still builds their `answer_data` from the form defaults (true=1, false=0; fill-in answers with points 1). Whether the backend ignores those under COMPLETENESS is unclear.
- **Blank options are treated differently by type:** `formToPayload` filters out blank text for multi-select and fill-in-the-blank, but not for multiple choice.
- **Time-limit and points bounds** (`min="2" max="300"`, `max="100000"`) exist only as HTML input attributes on the number fields; nothing else in the file enforces them. `GamesPage` `max_players` has `min="1" max="500"` likewise.
- **`SessionsPage`** hardcodes `wisc.edu` as the default SIS domain. Its delete goes through `/game/sessions/...` rather than an `/admin/` path.
- **`RosterPage` import always skips incomplete rows** (`mapRow` is called with `skipBlank = true`; no UI toggle). Server-side meanings of "updated" and "deactivated" in the result aren't visible from the frontend.
- **`UserDetailPage`** grants multiple courses/games with parallel `Promise.all` posts; if one fails the others may already have succeeded, and the panel stays open with an error.
- **Native `confirm()`** is used for deletes in `GamesPage`, `GuestsPage`, `UserDetailPage` and `QuestionEditorPage`, while `SessionsPage` uses an inline two-step confirm.
- Effects that call `load()` have `[courseId]` / `[userId]` / `[gameId]` dependencies but not `load` itself; no lint suppression comments are present, so I did not check whether the ESLint rule is enabled.
