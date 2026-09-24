# T8 — Image Support in Questions

> Draft spec, produced by the Elephant design-discussion process. Images are stored **in the
> database**, not disk or a separate file store. Sections below are labeled **Confirmed** (verified
> against source), **Decided** (a call this document makes and explains), or **Open** (needs
> explicit sign-off before implementation — see "What to confirm before implementation" at the end).
> T8 is being implemented while T4 (`docs/plans/t4-ui-restructuring.md`, fully speced and signed
> off) is implemented concurrently, on a separate branch, by someone else — see "Coordination with
> T4" under Detailed Implementation; that section is load-bearing, not a footnote.
> Goldfish-tested 2026-09-23 in a fresh session; findings are folded into this revision (see
> "Goldfish findings addressed in this revision" below).

## Design-review findings addressed in this draft

Three review passes ran during design, before any code — findings are folded into this document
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
3. **A Goldfish test on this draft (fresh session, no memory of the design discussion) surfaced four
   gaps, verified against source rather than just against this document, all now folded in below:**
   - The two flat `prompt_image_data`/`prompt_image_content_type` columns and the config-embedded
     `{data, contentType}` shape described "base64" and "`data:` URI" inconsistently — enough to let
     two implementers build incompatible pieces. Resolved by picking one canonical shape,
     `{data: <raw base64>, contentType: <mime>}`, used everywhere an image appears (prompt, options,
     `click_region`), with `data` never a `data:` URI — see "Backend — schema and validation" below.
   - Storing that shape as two flat string columns never got a MySQL type, and this file's own
     convention (`Text`, already used for `prompt`) caps at 64KB — about 100x too small for a 5MB
     image as base64. Resolved by making `prompt_image` a single nullable `JSON` column instead,
     matching how `config`/`answer_data` already avoid this exact problem.
   - `update_question`'s merge-dict fix, as first drafted, added the new field to the merged dict but
     not to the `if (...)` guard that decides whether the merge block runs at all — a `PUT` touching
     only the image would have skipped validation entirely, contradicting this document's own
     Verification checklist. Fixed by adding `prompt_image` to both.
   - The `import_game` legacy-`imageUrl` bypass was stated as an outcome ("imports successfully, no
     image") with no implementation mechanism, and the two obvious ones either loosen validation for
     every caller (breaking the "replace" decision) or duplicate validation logic (a drift pattern
     `services/CLAUDE.md` already documents elsewhere in this codebase). Resolved with a Pydantic v2
     validation-context flag that only `import_game` sets — see "Importing legacy `imageUrl` files"
     below.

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

No new table, no new router, no new upload endpoint. One new nullable JSON column on `Question`
(`prompt_image`, shaped `{data: <raw base64>, contentType: <mime>}`) for the one image field every
question type can have regardless of type; option images and the `click_region` image are embedded
in the same shape directly inside the existing `config` JSON, next to the type-specific fields they
already sit beside (`options`, `target`/radii). This is one canonical embedded-image shape used
everywhere — `data` is always raw base64, never a `data:` URI, so `contentType` is the single source
of truth for the MIME type rather than a second copy that could disagree with one baked into a URI
prefix. The browser-side "upload" reads the selected file via `FileReader.readAsDataURL()` and
strips its `data:<mime>;base64,` prefix to get the raw base64 for storage, including it as an
ordinary field in the same question create/update JSON payload every other field already goes
through — size and content-type checks become `validate_structure` checks, not a separate route's
job. Delivery is free: every payload that already includes a question's `prompt`/`config` (the
detail response, the live `new_question` socket event, both game-over summaries) carries the image
data along with it, so every existing `<img src={imageUrl}>` render site (`ClickRegionPicker` in
Admin, `ClickRegionCapture` and the option buttons in Player, both of Host's results/game-over
screens) builds a `data:` URI from the stored `{data, contentType}` and points its `src` there
instead of an external URL — a small, mechanical change to each, not a rewrite.

`click_region`'s `config.imageUrl` is **replaced**, not kept alongside the new mechanism — see
"Consequences of replacing `imageUrl`" below for what that costs and how it's mitigated.

### Every file this touches

| File | What changes |
|---|---|
| new Alembic revision | `questions.prompt_image` — one nullable `JSON` column, shaped `{data, contentType}`. No new table. |
| `backend/app/schemas/admin.py` | `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` gain `prompt_image`; `validate_structure` gains shape/size/content-type checks for option images, the `click_region` image, and the new `prompt_image` field (one canonical `{data: <raw base64>, contentType}` shape for all three); a real per-item shape check on `multiple_choice`/`multi_select` options (none exists today); the `click_region` branch also gains an import-context escape hatch (see "Importing legacy `imageUrl` files") |
| `backend/app/routers/admin.py` | `update_question`'s existing merge-then-revalidate block (confirmed current source, `admin.py:376-414` — it already re-validates on PUT, despite `schemas/CLAUDE.md` claiming otherwise) must add `prompt_image` to **both** its merged dict and the `if (...)` guard that decides whether the block runs at all — the dict alone isn't enough, see "Backend — schema and validation" below; `import_game` calls `QuestionCreate.model_validate(q, context={"import": True})` so `click_region` questions with legacy `imageUrl` (no `image`) still import (T6 compatibility, see below) — **also edited by T4 concurrently, see "Coordination with T4"** |
| `backend/app/services/game_service.py`, `backend/app/websocket/gateway.py` | `_question_payload`, `_host_question_payload`, `get_player_question_summary`, `get_host_question_summary` each need `prompt_image` added alongside `prompt`, which they already carry; `config.image` and reshaped `config.options` ride along for free since these already pass `config` through verbatim |
| `frontend/admin/src/pages/QuestionEditorPage.tsx` | prompt-image file input (`FileReader.readAsDataURL()`, then strip the `data:...;base64,` prefix before storing); `McOption` reshaped (text-or-image, not both); `ClickRegionPicker` swaps its URL `<Input>` for a file input; `buildMcPayload`/`buildMsPayload`/`questionToForm`/`formToPayload` and the read-only list preview updated for the new option shape — **check whether `frontend/host/src/pages/QuestionEditorPage.tsx` exists yet when this work lands; if so, apply the same edit there too** (see "Coordination with T4") |
| `frontend/player/src/pages/game/QuestionPage.tsx` | option buttons render text-or-image per option (currently plain `<span>{opt}</span>`, no image-load handling to reuse); `ClickRegionCapture`'s `src` becomes a `data:` URI built from `config.image.data`/`contentType` (`data` is raw base64, not already a URI); **prompt text plus an optional image added to all six branches — the prompt isn't rendered here at all today, confirmed against source, so this is new UI, not an addition to an existing block** |
| `frontend/host/src/pages/game/ResultsPage.tsx` | `buildBars`'s string-concatenated `label` needs restructuring to carry an image instead of just text |
| `frontend/host/src/pages/game/GameOverPage.tsx` | `QuestionCard`'s inline option rendering gains an image branch (simpler than `ResultsPage`'s change — option text already renders as its own node here, not folded into a bar's label string) |
| `frontend/host/src/types/game.ts`, `frontend/player/src/types/game.ts` | each app's own hand-maintained wire-type copy needs `options` widened and the `prompt_image` field added |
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

One new nullable `Question` column, `prompt_image: dict | None` (SQLAlchemy `JSON`, matching how
`config`/`answer_data` are already declared), added via a new Alembic revision — no new table, and
no separate size decision to get wrong: `JSON` has no small fixed cap, unlike `Text` (which this
file already uses for `prompt`/`description` and caps at 64KB, far under a single 5MB image as
base64). `QuestionCreate`/`QuestionUpdate`/`QuestionResponse` in `schemas/admin.py` carry the same
field.

**One canonical embedded-image shape, used everywhere an image appears — the prompt, each option,
and the `click_region` canvas:** `{data: <raw base64 str, no "data:" prefix>, contentType: <one of
image/png|jpeg|gif|webp>}`. `data` is deliberately *not* a `data:` URI, so `contentType` is the only
place the MIME type lives — there's no second, URI-embedded copy that could disagree with it. Every
render site builds the URI itself, `` `data:${contentType};base64,${data}` ``, rather than reading a
ready-made one out of storage.

`validate_structure` gains:
- For `multiple_choice`/`multi_select`: each item in `config.options` must be
  `{type: "text", value: <non-empty str>}` or `{type: "image", data: <raw base64 str>, contentType:
  <one of image/png|jpeg|gif|webp>}`, and `data`'s decoded byte length must be under the size cap
  (5 MB recommended — checked against `docker-compose.yml`'s `mysql` service, which sets no
  `max_allowed_packet` override, so the `mysql:8.0` image's built-in default applies with headroom
  to spare; that only bounds the wire packet, not column capacity, which is why `prompt_image` is
  `JSON` rather than a sized string column — see above). This is a real, new per-item shape check —
  today `validate_structure` only checks `isinstance(opts, list) and len(opts) >= 2`, per
  `schemas/CLAUDE.md`'s own "not checked" note; this isn't loosening an existing guarantee.
- For `click_region`: `config.image` (was `config.imageUrl`) must be `{data, contentType}` in the
  same shape and under the same size cap. Required unconditionally (matching today's `imageUrl`
  check, which runs regardless of grading type) **except when validating under import context** —
  see "Importing legacy `imageUrl` files" below. `answer_data.target`/radii checks are unchanged.
- For the new top-level `prompt_image` field: same shape/size/content-type checks; the field itself
  stays optional (nullable).
- Malformed base64 (fails to decode) is surfaced as a `ValueError` from this same check, like any
  other shape problem — it must not be allowed to raise an uncaught decode error that would surface
  as a bare 500 instead of the usual 422.

**`update_question`'s existing PUT-validation merge dict, and the condition that decides whether it
runs at all, both need `prompt_image` added.** Confirmed against current source
(`backend/app/routers/admin.py:376-414`): this route already re-validates `type`/`grading_type`/
`config`/`answer_data`/`prompt`/`time_limit_seconds`/`points_value` on `PUT`, but only when the
incoming body touches one of `type`/`grading_type`/`config`/`answer_data` — the `if (...)` guard at
`admin.py:380-385` checks only those four fields before entering the merge-and-revalidate block.
Adding `prompt_image` to the `merged = {...}` dict is necessary but **not sufficient**: a `PUT` that
sets *only* `prompt_image` — an entirely ordinary request, replacing just the prompt image — touches
none of the four fields the guard checks, so it would skip the merge block, and therefore skip
validation, entirely. The guard condition itself must also check `body.prompt_image is not None`, or
a bogus `prompt_image` value sails through unvalidated on `PUT` even though `POST` rejects it —
`schemas/CLAUDE.md`'s claim that "PUT has no validator" is stale (a second stale-doc instance found
during this design, after the Player app's `click_region`/`numeric_estimate` support being
undocumented), but only once both the guard and the merge dict are fixed together.

### Importing legacy `imageUrl` files

`import_game` (`backend/app/routers/admin.py`) calls `QuestionCreate(**q)` per question today
(confirmed, `schemas/CLAUDE.md`). A v1 `sample_games.json` `click_region` question has `imageUrl`,
never `image` — no bytes to give — and per T6 must keep importing unmodified. Loosening
`validate_structure`'s `click_region` check to accept `imageUrl`-only unconditionally would also
loosen it for the normal editor's create/update path, undermining the "replace `imageUrl`, don't
keep it" decision above. Instead, `import_game` validates via Pydantic v2's validation context —
`QuestionCreate.model_validate(q, context={"import": True})` — and `validate_structure` (as a
`model_validator(mode="after")` that accepts an `info: ValidationInfo` parameter) reads that context
to allow `imageUrl`-without-`image` for `click_region` *only* when `info.context` marks the call as
an import. Every other caller — `POST .../questions`, and `update_question`'s merge above — calls
plain `QuestionCreate(**merged)` with no context, so they stay strict by construction: a caller that
forgets to pass the context makes import *too strict* (fails loudly on a legacy file) rather than
making the editor path silently loose, which is the safer failure direction.

### Consequences of replacing `imageUrl` (accepted, not silently absorbed)

1. **Existing `click_region` questions lose their image.** A migration can add the new column, but
   it cannot safely re-fetch each existing `config.imageUrl` (dead links, no guaranteed network
   access from inside an Alembic migration, indefinite hang risk) — so any `click_region` question
   created before this ships has no image until someone re-opens it in the editor and uploads one.
   Recommend counting existing `click_region` questions before implementing; if it's a handful of
   dev/seed rows, this is a non-issue.
2. **T6's "v1 `sample_games.json` files must keep importing unmodified" guarantee is at risk.** A v1
   file's `click_region` question only ever has `imageUrl`, never `image` — it has no bytes to give.
   **Resolution:** the import-context bypass described in "Importing legacy `imageUrl` files" above
   — the question imports successfully with no image, not a 422. Every other creation path (the
   normal editor form, and any `PUT`) requires `image`, matching the "replace" decision for anything
   authored going forward.

### Frontend — Admin (`frontend/admin/src/pages/QuestionEditorPage.tsx`)

Prompt gains an optional file input alongside the existing prompt textarea; the selected file is
read client-side via `FileReader.readAsDataURL()`, which returns a full `data:<mime>;base64,<data>`
URI — the code strips that prefix to get the raw base64 payload, pairs it with the MIME type (from
`File.type` or the same prefix) into `{data, contentType}`, and holds it in form state, submitted as
`prompt_image` on save — reject oversized or wrong-content-type files in the UI before they're ever
added to the payload (`validate_structure` is the real gate, not this check, but this avoids a
round-trip for an obviously-bad file). `McOption` gains a per-option
toggle between text and image; `buildMcPayload`/`buildMsPayload`/`questionToForm`/`formToPayload`
(which currently collapse `McOption[]` straight to `string[]`) and the read-only per-question list
preview (currently `<span>{opt}</span>`) both need updating for the new shape. `ClickRegionPicker`
(currently a plain `<img src={imageUrl}>` fed by a debounced URL `<Input>`, with existing
load-failure/retry handling) swaps that `<Input>` for a file input; its `<img>` element and
load-failure/retry states carry over unchanged, just fed a `data:` URI built from
`config.image.data`/`contentType` instead of an external URL.

### Frontend — Player (`frontend/player/src/pages/game/QuestionPage.tsx`)

The `multiple_choice`/`multi_select` branches (currently `<button>{letter}{opt}</button>` per
option, `opt` a plain string) render either the existing text `<span>` or an `<img>` sized within
the button, per option — this file currently has zero image-load-failure handling anywhere in these
branches (unlike `ClickRegionCapture`, which already has some), so a broken-image state needs adding
alongside the new `<img>`. `ClickRegionCapture`'s `src` becomes a `data:` URI built from
`config.image.data`/`contentType` (`data` is raw base64, not already a URI — same construction as
`ClickRegionPicker`'s), no other change to its tap-capture/scoring-display logic. **Prompt rendering
does not exist in this file today** — confirmed by reading it: none of the six question-type
branches render `currentQuestion.prompt`, only `questionLabel` ("Question X of Y") and a `TimerBar`.
Each branch gains a prompt-text block (`currentQuestion.prompt`) plus an optional image immediately
below/alongside it, sourced from `currentQuestion.promptImage` — this is new rendering, not a small
edit to something existing, and touches all six branches, not just the ones that get option/canvas
images.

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
- `PUT`-ing an existing question with only a bogus `prompt_image` value (malformed shape, or `data`
  that isn't valid base64), touching no other field, is rejected — confirms both the
  `update_question` guard condition and the merge-dict fix actually gate it, not just `POST`.
- A `POST`/`PUT` through the normal editor path (no import context) with `click_region`'s legacy
  `imageUrl` and no `image` is rejected — confirms the import bypass is scoped to import only, not
  loosened for every caller.
- `pytest` (full integration suite) and `python scripts/seed_demo.py` both still run clean after the
  schema change — neither builds a question payload that the reshaped fields would reject.

## What to confirm before implementation

All four resolved 2026-09-23, immediately before implementation started:

1. **Existing `click_region` questions losing their image: accepted.** `sample_games/*.json` has
   exactly one `click_region` question (a bundled example file, not live data — it round-trips fine
   via the import-context bypass regardless of this decision); the dev DB wasn't running to count any
   real rows, and this is pre-launch/dev data, so the loss is accepted without further checking.
2. **Size cap (5 MB) and allowed content types (`png`/`jpeg`/`gif`/`webp`): accepted as-is.**
3. **Coordination with T4's implementer on the two overlaps (`import_game`, and
   `frontend/host/src/pages/QuestionEditorPage.tsx`'s creation timing): confirmed done.**
4. **The exact current render location of a question's prompt in `frontend/player/src/pages/game/
   QuestionPage.tsx`: resolved, and it changes this document's Player scope.** Read directly: the
   prompt is not rendered anywhere in this file, in any of the six question-type branches — every
   branch shows `questionLabel` ("Question X of Y") and a `TimerBar`, but never
   `currentQuestion.prompt`. The type carries it (`types/game.ts:24`) and it's used later in
   `GameOverPage.tsx`'s recap, just never during the live question. This document originally assumed
   prompt text already rendered here and just needed an image "alongside" it — that assumption was
   wrong. **Decision: T8 adds the missing prompt text display together with the optional image**, in
   the same change to this file, since an image with no question text above it isn't usable on its
   own. This is a small scope addition to the "Frontend — Player" section below, not a new open
   question.
