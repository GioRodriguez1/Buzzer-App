# T8 — Image Support in Questions

> Draft spec, produced by the Elephant design-discussion process. Images are stored **in the
> database**, not disk or a separate file store. Sections below are labeled **Confirmed** (verified
> against source), **Decided** (a call this document makes and explains), or **Open** (needs
> explicit sign-off before implementation — see "What to confirm before implementation" at the end).
> T8 is being implemented while T4 (`docs/plans/t4-ui-restructuring.md`, fully speced and signed
> off) is implemented concurrently, on a separate branch, by someone else — see "Coordination with
> T4" under Detailed Implementation; that section is load-bearing, not a footnote.

## Design-review findings addressed in this draft

Two review passes ran during design, before any code — findings are folded into this document
directly rather than left as open tradeoffs.

1. **First design pass proposed a normalized `images` table** (a new model, an unauthenticated
   `GET /api/images/{uuid}` route keyed on an unguessable UUID, and synchronous cleanup logic to
   delete orphaned rows on question update/delete). A self-critique pass against that draft, before
   any implementation, found three real problems it would have shipped with:
   - **Export/import portability would have broken.** `GET /admin/games/{id}/export` bundles
     `config`/`answer_data` verbatim into the exported JSON. Image bytes in a separate table are
     never included — exporting a game with a `click_region` image and re-importing it (same DB or
     a fresh one) would produce a dangling `imageId`, a real regression against the portable-file
     guarantee T6 makes for `sample_games/*.json`.
   - **The unauthenticated-ID tradeoff was underweighted.** IDs would leak into every JSON response,
     the live socket.io broadcast, and export files, and never expire. Once known, an image would be
     permanently, anonymously viewable — including after a course ends. Fine for a decorative image,
     not obviously fine for anything resembling exam content.
   - **Cleanup-diffing, as first drafted, had a bug.** Diffing "old vs. new" per field is wrong if
     two fields ever reference the same image ID (nothing prevents it — "1:1" is a UI policy, not a
     DB constraint); deleting because one field's reference changed could delete an image a second
     field still points to.
2. **A follow-up question — "why store this as a table at all; why not just a column?" — reframed
   the whole design**, not just answered the question literally. The two 1:1 image fields (the
   question prompt, the `click_region` canvas) can be plain columns; only option images (a variable
   count) inherently need to live inside a JSON structure. More importantly: storage shape (column
   vs. table) never actually answered *delivery* — a separately-fetchable resource, table row or
   column behind its own route, still hits the same wall (`<img src>` can't carry this app's Bearer
   token) that motivated the unauthenticated-route idea in the first place. Delivering the bytes as
   base64 inside a JSON response the frontend already fetches with normal auth sidesteps the
   question entirely. That synthesis is this document's actual recommendation — no table, no new
   route, no cleanup-diffing logic — and it resolves all three findings above by construction, not
   as a remaining tradeoff.

## Problem

Buzzer's question authoring has no image support at all. `click_region` (T7) has exactly one image
mechanic — `config.imageUrl`, a plain external-URL string the admin pastes in and hopes stays
reachable — and `multiple_choice`/`multi_select` options are plain text strings. T8 asks for images
to become a first-class part of a question: in the prompt (alongside text, any question type), as a
multiple-choice/multi-select option, and as the `click_region` canvas background — uploaded through
the editor, viewed/replaced/deleted through the interface, stored entirely in the database. Nothing
in this app currently stores binary data anywhere (confirmed: no `LargeBinary`/`BLOB` column exists
in `models/` or any of the three Alembic revisions) — T8 is the first such feature, in whatever form
it lands, and there's no existing pattern in this codebase to imitate for it.

## Technical Plan

No new table, no new router, no new upload endpoint. Two new nullable columns on `Question`
(`prompt_image_data`, `prompt_image_content_type` — both base64/content-type strings) for the one
image field every question type can have regardless of type; option images and the `click_region`
image are embedded as base64 directly inside the existing `config` JSON, next to the type-specific
fields they already sit beside (`options`, `target`/radii). The browser-side "upload" is just
reading the selected file into a base64 string (`FileReader`) and including it as an ordinary field
in the same question create/update JSON payload every other field already goes through — size and
content-type checks become `validate_structure` checks, not a separate route's job. Delivery is
free: every payload that already includes a question's `prompt`/`config` (the detail response, the
live `new_question` socket event, both game-over summaries) carries the image data along with it,
so every existing `<img src={imageUrl}>` render site (`ClickRegionPicker` in Admin,
`ClickRegionCapture` and the option buttons in Player, both of Host's results/game-over screens)
just points its `src` at the base64 `data:` URI directly instead of an external URL — a small,
mechanical change to each, not a rewrite.

`click_region`'s `config.imageUrl` is **replaced**, not kept alongside the new mechanism — see
"Consequences of replacing `imageUrl`" below for what that costs and how it's mitigated.

### Every file this touches

| File | What changes |
|---|---|
| new Alembic revision | `questions.prompt_image_data`, `questions.prompt_image_content_type` — both nullable strings. No new table. |
| `backend/app/schemas/admin.py` | `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` gain `prompt_image_data`/`prompt_image_content_type`; `validate_structure` gains shape/size/content-type checks for option images, the `click_region` image, and the two new prompt-image fields; a real per-item shape check on `multiple_choice`/`multi_select` options (none exists today) |
| `backend/app/routers/admin.py` | `update_question`'s existing merge-then-revalidate block (confirmed current source, `admin.py:376-414` — it already re-validates on PUT, despite `schemas/CLAUDE.md` claiming otherwise) must add the two new prompt-image fields to its merged dict; `import_game` gets a legacy-`imageUrl` acceptance case for `click_region` questions (T6 compatibility, see below) — **also edited by T4 concurrently, see "Coordination with T4"** |
| `backend/app/services/game_service.py`, `backend/app/websocket/gateway.py` | `_question_payload`, `_host_question_payload`, `get_player_question_summary`, `get_host_question_summary` each need the two prompt-image fields added alongside `prompt`, which they already carry; `config.image` and reshaped `config.options` ride along for free since these already pass `config` through verbatim |
| `frontend/admin/src/pages/QuestionEditorPage.tsx` | prompt-image file input; `McOption` reshaped (text-or-image, not both); `ClickRegionPicker` swaps its URL `<Input>` for a file input; `buildMcPayload`/`buildMsPayload`/`questionToForm`/`formToPayload` and the read-only list preview updated for the new option shape — **check whether `frontend/host/src/pages/QuestionEditorPage.tsx` exists yet when this work lands; if so, apply the same edit there too** (see "Coordination with T4") |
| `frontend/player/src/pages/game/QuestionPage.tsx` | option buttons render text-or-image per option (currently plain `<span>{opt}</span>`, no image-load handling to reuse); `ClickRegionCapture`'s `src` becomes `config.image.data` directly; prompt rendering gains an optional image |
| `frontend/host/src/pages/game/ResultsPage.tsx` | `buildBars`'s string-concatenated `label` needs restructuring to carry an image instead of just text |
| `frontend/host/src/pages/game/GameOverPage.tsx` | `QuestionCard`'s inline option rendering gains an image branch (simpler than `ResultsPage`'s change — option text already renders as its own node here, not folded into a bar's label string) |
| `frontend/host/src/types/game.ts`, `frontend/player/src/types/game.ts` | each app's own hand-maintained wire-type copy needs `options` widened and the two prompt-image fields added |
| `tests/integration/` | new scenarios for image-bearing questions round-tripping through create/import/export; re-check `tests/integration/conftest.py` and `scripts/seed_demo.py` — any place that builds a question payload directly, not just the two known callers of `POST .../games`, per the exact lesson T4's "second Goldfish pass" already demonstrated for a different required-field change |

## Alternatives

**Normalized `images` table + unauthenticated serve route, vs. the base64-embedded design chosen.**
Considered first, rejected after a self-critique pass (see "Design-review findings" above) found it
breaks export/import portability, weakens access control on anything sensitive, and needs cleanup
logic with a real correctness bug in its first draft. The base64-embedded design resolves all three
by not creating a separately-addressable resource in the first place. Real cost accepted in
exchange: ~33% base64 size bloat, and a `PUT` that only fixes a typo still re-sends the whole image,
since `config` is replaced wholesale on update (confirmed: `update_question` assigns
`question.config = body.config` as a full replacement, not a merge) — inherent to embedding, not
avoided by any alternative considered.

**Authenticated fetch + blob-URL delivery (like the existing `api.download()` pattern), vs. plain
`data:` URIs.** Considered as a way to keep images behind this app's normal auth without a public
route. Rejected: it would require every current `<img src={imageUrl}>` site (`ClickRegionPicker`,
`ClickRegionCapture`, both Host result screens, the option buttons across three independent
frontends) to become an async-fetch-and-object-URL wrapper — real, repeated plumbing for a benefit
(bytes technically behind auth) that base64-inline already gets for free, since the image only ever
travels inside a JSON response that was already authenticated to fetch.

**Keeping `config.imageUrl` alongside the new mechanism, vs. replacing it outright.** Considered to
avoid the backward-compatibility cost below. Rejected (a product decision, not a technical one) —
"replace" was chosen specifically to have exactly one authoring path going forward, at the accepted
cost of existing `click_region` questions losing their image until manually re-uploaded (see
"Consequences" below).

**A shared, browsable image library (upload once, reuse across questions), vs. images scoped 1:1 to
the field that uploaded them.** Rejected — real scope beyond what's asked (reference-counting before
delete, a new browsing UI), and once no image is ever reused, most of the normalized-table
alternative's justification for existing (dedup via shared references) evaporates anyway, which is
part of what motivated the base64-embedded design above.

## Detailed Implementation

### Backend — schema and validation

Two new nullable `Question` columns, `prompt_image_data: str | None` and
`prompt_image_content_type: str | None`, both base64/MIME strings, added via a new Alembic revision
(no new table). `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` in `schemas/admin.py` carry the
same two fields.

`validate_structure` gains:
- For `multiple_choice`/`multi_select`: each item in `config.options` must be
  `{type: "text", value: <non-empty str>}` or `{type: "image", data: <data: URI str>, contentType:
  <one of image/png|jpeg|gif|webp>}`, and the base64 payload's decoded byte length must be under the
  size cap (5 MB recommended — checked against `docker-compose.yml`'s `mysql` service, which sets no
  `max_allowed_packet` override, so the `mysql:8.0` image's built-in default applies with headroom
  to spare). This is a real, new per-item shape check — today `validate_structure` only checks
  `isinstance(opts, list) and len(opts) >= 2`, per `schemas/CLAUDE.md`'s own "not checked" note; this
  isn't loosening an existing guarantee.
- For `click_region`: `config.image` (was `config.imageUrl`) must be `{data, contentType}` in the
  same shape and under the same size cap, unconditionally (matching today's `imageUrl` check, which
  runs regardless of grading type). `answer_data.target`/radii checks are unchanged.
- For the two new top-level prompt-image fields: same shape/size/content-type checks, both optional.

**`update_question`'s existing PUT-validation merge dict must add the two new prompt-image fields
explicitly.** Confirmed against current source (`backend/app/routers/admin.py:376-414`): this route
already re-validates `type`/`grading_type`/`config`/`answer_data`/`prompt`/`time_limit_seconds`/
`points_value` on `PUT` by merging the incoming body onto the existing row's values and re-running
`QuestionCreate(**merged)` — `schemas/CLAUDE.md`'s claim that "PUT has no validator" is stale (a
second stale-doc instance found during this design, after the Player app's `click_region`/
`numeric_estimate` support being undocumented). Without adding `prompt_image_data`/
`prompt_image_content_type` to that merge dict, a `PUT` could set bogus image data and bypass
validation entirely — the merge dict is the actual enforcement point, not the schema by itself.

### Consequences of replacing `imageUrl` (accepted, not silently absorbed)

1. **Existing `click_region` questions lose their image.** A migration can add the new columns, but
   it cannot safely re-fetch each existing `config.imageUrl` (dead links, no guaranteed network
   access from inside an Alembic migration, indefinite hang risk) — so any `click_region` question
   created before this ships has no image until someone re-opens it in the editor and uploads one.
   Recommend counting existing `click_region` questions before implementing; if it's a handful of
   dev/seed rows, this is a non-issue.
2. **T6's "v1 `sample_games.json` files must keep importing unmodified" guarantee is at risk.** A v1
   file's `click_region` question only ever has `imageUrl`, never `image` — it has no bytes to give.
   **Resolution:** `import_game`'s per-question validation specifically accepts a `click_region`
   question with `imageUrl` present and `image` absent — the question imports successfully with no
   image, not a 422. Every other creation path (the normal editor form) requires `image`, matching
   the "replace" decision for anything authored going forward.

### Frontend — Admin (`frontend/admin/src/pages/QuestionEditorPage.tsx`)

Prompt gains an optional file input alongside the existing prompt textarea; the selected file is
read client-side via `FileReader` into a base64 string and held in form state, submitted as
`prompt_image_data`/`prompt_image_content_type` on save — reject oversized or wrong-content-type
files in the UI before they're ever added to the payload (`validate_structure` is the real gate, not
this check, but this avoids a round-trip for an obviously-bad file). `McOption` gains a per-option
toggle between text and image; `buildMcPayload`/`buildMsPayload`/`questionToForm`/`formToPayload`
(which currently collapse `McOption[]` straight to `string[]`) and the read-only per-question list
preview (currently `<span>{opt}</span>`) both need updating for the new shape. `ClickRegionPicker`
(currently a plain `<img src={imageUrl}>` fed by a debounced URL `<Input>`, with existing
load-failure/retry handling) swaps that `<Input>` for a file input; its `<img>` element and
load-failure/retry states carry over unchanged, just fed a `data:` URI instead of an external URL.

### Frontend — Player (`frontend/player/src/pages/game/QuestionPage.tsx`)

The `multiple_choice`/`multi_select` branches (currently `<button>{letter}{opt}</button>` per
option, `opt` a plain string) render either the existing text `<span>` or an `<img>` sized within
the button, per option — this file currently has zero image-load-failure handling anywhere in these
branches (unlike `ClickRegionCapture`, which already has some), so a broken-image state needs adding
alongside the new `<img>`. `ClickRegionCapture`'s `src` becomes `config.image.data` directly, no
other change to its tap-capture/scoring-display logic. Prompt rendering gains an optional image
alongside the existing prompt text — exact current render location to be confirmed against source
before implementation (not yet pinned down by this document).

### Frontend — Host (`ResultsPage.tsx`, `GameOverPage.tsx`)

`ResultsPage.tsx`'s `buildBars` currently folds each option into one composed string,
`` `${optionLabel(i)}  ${opt}` ``, for `AnswerBarChart`'s plain-text `<span>{bar.label}</span>`. An
image option can't be represented as a string concatenation — `BarChartProps['bars'][number].label`
needs to become richer (or split into separate `letter`/`option` fields) so `AnswerBarChart` can
render an `<img>` conditionally. `GameOverPage.tsx`'s `QuestionCard` already renders each option's
text as its own JSX node, separate from its bar (`<span>{opt}</span>` next to an `AnswerBar` whose
own `label` is just the letter) — a more natural seam to add an image branch to; the two files are
independent (`optionLabel` is redefined in both, not shared), so both need the change, not just one.

### Coordination with T4 (concurrent implementation — not hypothetical)

`docs/plans/t4-ui-restructuring.md` is fully speced and signed off; its implementation is happening
in parallel with T8's, on a separate branch, by a different person. Two concrete overlaps, both
communicated to T4's implementer directly (not just noted here):

1. **`import_game` in `backend/app/routers/admin.py` is edited by both.** T4 adds a `course_id` form
   parameter and merges it into `GameCreate`, near the top of the function; T8 adds the legacy-
   `imageUrl` acceptance branch inside the per-question validation loop, further down. The two
   edited regions are likely far enough apart to auto-merge without conflict markers, but whoever
   merges second should manually verify the combined function is correct regardless of what git
   reports — a clean auto-merge and a correct merged function aren't the same guarantee here.
2. **`frontend/host/src/pages/QuestionEditorPage.tsx` (created by T4, as a copy of Admin's file) will
   very likely be created *before* T8's changes exist**, since T4's implementation started first.
   That means when this document's Admin `QuestionEditorPage.tsx` work is actually done, check
   whether the Host copy already exists — if so, apply the same image-support edit to both files,
   not just Admin's, the same way this repo's existing per-app-copy convention already requires for
   every other question-editor change. T4's own spec text ("No change — already handles all six
   types" / the host copy "carried over unchanged") will be stale the moment T8's changes exist;
   T4's implementer has been told directly rather than left to discover it at merge time.

Lower-risk, same-file-different-region overlaps, more likely to auto-merge cleanly but not
guaranteed: `backend/app/models/game.py` (T4 edits `Game`/removes `UserGameAccess`; T8 adds columns
to `Question` — different classes), `backend/app/schemas/admin.py` (different classes),
`backend/app/services/game_service.py` (different functions).

## Known open risks

- **Base64 payload cost is accepted, not mitigated.** ~33% size bloat over raw bytes; every
  question-list fetch (not just single-question views) carries full image data for any question that
  has one; a `PUT` that only changes an unrelated field still re-sends the whole image, since
  `config` is replaced wholesale on update. No alternative considered avoided this for free — see
  "Alternatives."
- **No server-side re-encoding or EXIF-stripping.** No image library (e.g. Pillow) exists in
  `requirements.txt` today; this stores exactly what's uploaded, trusting the content-type and size
  checks. Uploaded images keep their EXIF metadata (e.g. location data from a phone photo) — worth
  knowing, not a v1 requirement to fix.
- **Content-type validation trusts the client's `Content-Type` header, not the actual bytes.**
  Nothing in this app currently does magic-byte sniffing anywhere; a whitelist check on the header
  is the minimum bar this document sets, real sniffing is a nice-to-have, not required.
- **`report_service.py`'s HTML session report** already has no chart/badge for `click_region`,
  `multi_select`, or `numeric_estimate` (a documented, pre-existing T7 gap — same file T4 flags for
  the same reason). T8 widens this further: even the three question types the report does handle
  won't show prompt or option images. Pre-existing, not this feature's job to fix.
- **Existing `click_region` questions lose their image until manually re-uploaded** (see
  "Consequences of replacing `imageUrl`" above) — accepted, not resolved, pending confirmation this
  is acceptable given however many such questions actually exist today.

## Verification

- Upload an image through Admin and attach it to: a question's prompt, one option of a
  `multiple_choice`/`multi_select` question, and a `click_region` question's canvas. Save, then
  confirm it renders correctly in the Admin editor's own preview, a live Host session (question
  screen, results, game-over), and a live Player session (question screen, results, game-over).
- A `click_region` question created through the normal editor form without an image is rejected by
  `validate_structure` (422); a `multiple_choice`/`multi_select` question with a malformed option
  item (missing `type`, or `type: "image"` with no `data`) is likewise rejected.
- A v1 `sample_games.json` file with a `click_region` question (`imageUrl`, no `image`) still imports
  successfully through Admin's "Import JSON" and shows "no image yet," not a 422.
- A game with images, exported and re-imported into the same database, reproduces working images —
  not dangling references. (The check the rejected normalized-table design would have failed.)
- An oversized or wrong-content-type file is rejected with a clear client-side error before ever
  reaching the server, and independently rejected server-side by `validate_structure` if the
  client-side check is bypassed.
- `PUT`-ing an existing question with a bogus `prompt_image_data` value (not a `data:` URI) is
  rejected — confirms the `update_question` merge-dict fix actually gates it, not just `POST`.
- `pytest` (full integration suite) and `python scripts/seed_demo.py` both still run clean after the
  schema change — neither builds a question payload that the reshaped fields would reject.

## What to confirm before implementation

1. **Existing `click_region` questions losing their image is an acceptable cost.** Not resolved by
   this document — see "Consequences of replacing `imageUrl`." Recommend counting existing
   `click_region` questions first; if the count is non-trivial, revisit before implementing rather
   than after.
2. **Size cap (5 MB) and allowed content types (`png`/`jpeg`/`gif`/`webp`) are acceptable defaults.**
   Not load-bearing to the architecture — easy to change later, but worth a deliberate yes rather
   than an assumed one.
3. **Coordination with T4's implementer on the two overlaps above has actually happened** (not just
   documented here) — `import_game`, and the timing of when `frontend/host/src/pages/
  QuestionEditorPage.tsx` gets created relative to this work.
4. **The exact current render location of a question's prompt in `frontend/player/src/pages/game/
   QuestionPage.tsx`** — noted above as not yet confirmed against source; pin down before writing
   the prompt-image UI for that file.
