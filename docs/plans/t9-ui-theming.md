# T9 — UI Look-and-Feel & Theming

> Spec produced by the Elephant design-discussion process (2026-10-03). Labels used below:
> **Confirmed** = verified against source during design; **Decided** = a call this document makes
> and explains; **Verify** = something the implementer must check in the code before acting, because
> design did not read that exact spot. Not yet Goldfish-tested.
>
> Visual reference: [`docs/design-references/notion-design-spec.md`](../design-references/notion-design-spec.md)
> (the "Notion spec"). Architecture context: `frontend/CLAUDE.md` and each app's `src/CLAUDE.md`.

## Problem

All three frontends (Player, Host, Admin) hard-wire one dark slate palette: `#0f172a` / `#f8fafc` on
`body` in each `src/index.css`, plus roughly 980 raw Tailwind palette utilities (host ~413, admin
~359, player ~207). There is no theme support anywhere, and many text/background pairs fail WCAG
AA. T9 (see `instructions.md`) requires:
- a semantic colour-token layer with raw palette utilities eliminated outside the token definitions;
- complete light and dark themes in all three apps;
- a visible toggle in each app, OS `prefers-color-scheme` on first visit, the choice persisted;
- 4.5:1 body-text contrast and visible focus states;
- Player thumb-friendly, Host readable from the back of a classroom, Admin dense but scannable;
- T7/T8 surfaces themed; before/after screenshots in `docs/ui/`.

The design direction is the Notion spec (warm paper canvas, near-black Inter, one structural blue,
hairlines and faint shadows, a single deep-indigo "night" band), with live gameplay kept energetic.

## Technical Plan

1. **One shared, framework-free theme folder**, `frontend/shared/theme/`. It holds the CSS
   custom-property tokens (the only place colour literals may exist), a Tailwind preset that
   *replaces* Tailwind's colour palette with those tokens, and a tiny DOM-only `theme.ts` for
   reading, setting and subscribing to the theme. All three apps consume it.
2. **Theme is an attribute on `<html>`**: `data-theme="light|dark"`. An inline script in each
   `index.html` sets it before first paint. **Decided:** the toggle is two-state Light/Dark with no
   "System" option in the UI. First visit follows `prefers-color-scheme`. Nothing is stored until
   the user clicks the toggle; after that the stored choice wins.
3. **Gameplay is a "stage"**: an element with `data-surface="stage"` re-points the same semantic
   tokens to a deep-indigo night palette. Everything under `/game/:code/*` in Host and Player is
   on stage. Everything else (login, join, home, management, all of Admin) is on Notion "paper".
   Components never know which surface they are on; the CSS cascade re-skins them.
4. **Answer tiles** get a dedicated 8-colour tile palette (deepened Notion sticker hues), each with
   a contrast-checked label colour, a raised edge, and a shape glyph, so colour is never the only
   cue.
5. **React components stay per app**, matching the repo's existing convention. Admin's and Host's
   shared primitives stay byte-identical. Each app gets a `ThemeToggle` plus retokened and new
   primitives.
6. **Two guard scripts**: one rejects raw palette utilities and colour literals; one computes WCAG
   contrast for every declared token pair. Together with `npm run build`, these are the safety net
   (there are no frontend tests).

## Alternatives

| Considered | Why it lost |
|---|---|
| Tailwind `dark:` variants on every class | Doubles the class count, and a forgotten `dark:` silently leaves a light colour in dark mode. CSS variables let one class work in both themes, and in the stage. **`dark:` variants are banned in T9.** |
| `extend` Tailwind colours instead of replacing them | Leftover `bg-slate-800` classes would keep rendering and hide unmigrated spots. Replacing makes any leftover generate no CSS, which is visible, and the grep guard lists them. |
| Copy tokens/preset into each app | Matches the repo's "share conventions, not code" habit, but three copies of every colour drift. **Decided** by the user: one shared folder. |
| Shared React components in `frontend/shared/` | Files there cannot resolve `react` / `lucide-react` / `clsx`: the only `node_modules` above them is the repo root's, which has just `concurrently` (**Confirmed**). Fixing that means a workspace or `resolve.dedupe` changes. The shared folder therefore holds only dependency-free files. |
| Full-colour takeover per question (Kahoot-like) | Highest energy, but it abandons the Notion direction and makes 4.5:1 in two themes very hard. The user chose the stage band instead. |
| Gameplay on plain paper with only loud tiles | Most cohesive but least "game show". Rejected by the user. |
| Tri-state toggle (Light/Dark/System) | Gives a way back to following the OS, but adds a less obvious control. **Decided** by the user: two-state. |
| Google Fonts `<link>` / system font stack | Google Fonts needs internet access to a third party from every student phone and the projector. The system stack loses the Notion look. **Decided** by the user: self-host Inter. |
| Playwright screenshot script | Reproducible, but heavy setup. **Decided** by the user: manual capture, with an exact shot list (below). |
| Use the Notion spec's colours verbatim | Measured failures: `#0075de` as text on `#f6f5f4` is 4.19:1; `ink-faint` `#a39e98` is 2.4–2.7:1; sticker colours under white text are 2.4–3.8:1; the input hairline is about 1.3:1 (fails WCAG 1.4.11's 3:1 for input boundaries). The token table corrects each of these. |

## Scope boundary (Decided — this MR contains T9 only)

**In:** tokens, both themes, toggle/persistence, typography, spacing and hierarchy, primitives,
contrast fixes, focus states, `color-scheme`, colour-independent cues *on surfaces T9 restyles*
(tile glyphs, heatmap legend, ✓ labels), context-fit sizing, the Player zoom unlock,
`aria-label`/`aria-pressed` on the new toggle, the guard scripts, screenshots, and the
context-hierarchy sync.

**Out (follow-ups; do not fix in this branch):**
- Literal `…` / `·` / `±` escapes rendering verbatim in host & admin
  `QuestionEditorPage.tsx`, admin `GamesPage.tsx`, `GuestsPage.tsx`, `UsersPage.tsx`. When restyling
  those lines, **change class attributes only; leave the escape text byte-for-byte unchanged.**
- Player MC/T-F "which option did I pick" highlight. `QuestionPage.tsx` only calls `submit(...)` and
  stores no chosen index for MC/T-F (**Confirmed**), so this needs new state, which is a behaviour
  change.
- Existing icon-only buttons missing `aria-label`, `<label>`s not linked to inputs, the
  keyboard-unreachable `<div onClick>` user row in admin `UsersPage.tsx`, and Admin narrow-screen
  layout.
- One exception, which *is* in scope: any interactive element that currently has no visible focus
  style gets one (the global rule in §1 gives it automatically).

## Detailed Implementation

### 0. Before-screenshots (first, before any file changes)

Capture the "before" set (dark only; that is the only theme that exists) per the shot list in §9,
into `docs/ui/before/`. Commit them on this branch before any code change.

### 1. Make config edits actually take effect (blocking prerequisite)

**Confirmed:** every app has git-ignored `tailwind.config.js`, `tailwind.config.d.ts`,
`vite.config.js` and `vite.config.d.ts` next to the `.ts` sources. They are emitted by `tsc -b`
because `tsconfig.node.json` is `composite`. Tailwind 3.4 resolves `tailwind.config.js` before
`.ts`, and Vite resolves `vite.config.js` before `.ts`. Editing only the `.ts` files does nothing in
dev.

- Delete those four emitted files in all three apps.
- Change each `tsconfig.node.json` so `tsc -b` no longer writes output next to the sources: redirect
  the emit, e.g. `outDir` (and `tsBuildInfoFile`) under `node_modules/.tmp/`, keeping `composite`
  if `tsconfig.json` references it.
- **Acceptance:** after `npm run build` from the repo root, no `tailwind.config.js` / `vite.config.js`
  exists in any app folder, and the build is green.

### 2. Shared theme folder: `frontend/shared/theme/`

Three files, none importing anything:

**`tokens.css`**
- Every token is an RGB channel triplet (e.g. `--canvas: 246 245 244`), so Tailwind's
  `rgb(var(--canvas) / <alpha-value>)` keeps opacity modifiers (`bg-surface/60`) working.
- Scopes, in this order:
  1. `:root, [data-theme="light"]`: light values.
  2. `[data-theme="dark"]`: dark values.
  3. `[data-surface="stage"]`: light-theme stage values.
  4. `[data-theme="dark"] [data-surface="stage"]`: dark-theme stage values.
- `color-scheme: light` / `dark` on the two theme scopes (fixes native selects, file inputs,
  spinners, checkboxes). The stage sets `color-scheme: dark` in both themes.
- Shadows as tokens too: `--shadow-1` and `--shadow-2` hold the Notion spec's layered rgba stacks
  (§ "Elevation & Depth"). Dark theme uses the same stacks with roughly 3× alpha, since they vanish
  on dark.
- In an `@layer base` block:
  - `html { background: rgb(var(--canvas)); color: rgb(var(--fg)); }` and the same on `body`. This
    replaces the hex rules in each `index.css`.
  - A **global focus rule**: `:focus-visible { outline: 2px solid rgb(var(--focus)); outline-offset: 2px; }`
    plus `:focus:not(:focus-visible) { outline: none; }`. This is how every raw `<button>`, NavLink,
    `<select>`, file input and link gets a visible focus state without per-element classes.
  - `[data-surface="stage"] { background: rgb(var(--canvas)); color: rgb(var(--fg)); }` so a stage
    root paints itself.
- **This is the only file in the repo allowed to contain hex/rgb colour literals** (the QR library's
  internal defaults aside; see Host).

**`tailwind-preset.ts`**
- `theme.colors` is **replaced** (not extended) with: `transparent`, `current`, `inherit`, and every
  token below mapped as `rgb(var(--name) / <alpha-value>)`. No `white`, `black`, `slate`, etc. exist
  afterwards.
- `theme.extend.fontFamily.sans`: `['"Inter Variable"', 'Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Helvetica', 'Arial', 'sans-serif']`.
- `theme.extend.fontSize` adds the Notion scale as named sizes, each with line-height and
  letter-spacing from the Notion spec's typography table: `display-1` 64/1.0/−2.125px/700,
  `display-2` 54/1.04/−1.875px/700, `heading-1` 40/1.1/−1px/700, `heading-2` 26/1.23/−0.625px/700,
  `heading-3` 22/1.27/−0.25px/700, `title` 20/1.4/−0.125px/600, `body` 16/1.5, `body-sm` 15/1.33,
  `caption` 14/1.43, `eyebrow` 12/1.33/+0.125px/600.
  - Plus `stage-question`: `clamp(2.5rem, 3.6vw, 4.5rem)` / 1.1 / −1px / 700, for Host on a projector.
  - Tailwind's default sizes (`text-sm` … `text-8xl`) remain available.
- `theme.borderRadius` is **replaced** with the Notion scale: `none` 0, `DEFAULT` 4px, `xs` 4px,
  `sm` 5px, `md` 8px, `lg` 12px, `xl` 16px, `2xl` 20px (game tiles only), `full` 9999px.
  - Note: this changes what existing `rounded-lg` / `rounded-xl` mean. Every file is being
    restyled anyway; pick radii from the rules in §4, not from the old classes.
- `theme.extend.boxShadow`: `1: var(--shadow-1)`, `2: var(--shadow-2)`.
- No `darkMode` key: `dark:` variants are not used.

**`theme.ts`**
Pure DOM, no imports. Storage key `buzzer-theme`, values `'light' | 'dark'`.
- `getTheme(): 'light' | 'dark'`: stored value if valid, else
  `matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'`.
- `applyTheme(t)`: sets `document.documentElement.dataset.theme = t`.
- `setTheme(t)`: stores, applies, notifies subscribers. **Only this function writes storage, and
  only the toggle calls it.**
- `toggleTheme()`: `setTheme(getTheme() === 'dark' ? 'light' : 'dark')`.
- `subscribe(fn): () => void`, for the toggle's icon state.
- On module load, it registers two listeners:
  - a `matchMedia` change listener that re-applies the theme **only while nothing is stored**;
  - a `storage` event listener, so other open tabs of the same origin follow.
- Every `localStorage` access is wrapped in try/catch (private mode or blocked storage). On failure
  it behaves as "nothing stored" and never throws.

**Inline bootstrap in each app's `index.html` `<head>`**, before any stylesheet or module script:
a ~6-line IIFE with the same resolution logic (try/catch storage → matchMedia → set
`data-theme`). It must be inline to avoid a flash of the wrong theme, so it is duplicated ×3 on
purpose. Keep the key name and values identical to `theme.ts`.

### 3. Wiring each app (same in host, player, admin)

| File | Change |
|---|---|
| `src/index.css` | Keep the three `@tailwind` directives. Add `@import '../../shared/theme/tokens.css';` as the **first** line (CSS `@import` must precede other rules). Remove the `body` background/colour hex rules. Player keeps `-webkit-tap-highlight-color: transparent`. |
| `tailwind.config.ts` | `presets: [preset]` importing `../shared/theme/tailwind-preset`. Remove the local `fontFamily` extend (the preset owns it). `content` unchanged. |
| `tsconfig.node.json` | Add `../shared/theme/tailwind-preset.ts` to `include` (composite projects require every compiled file to be listed). Plus the §1 emit change. |
| `tsconfig.json` | `include: ["src", "../shared/theme"]`. |
| `vite.config.ts` | `server.fs.allow: ['..']`, so dev can serve `../shared/theme/theme.ts`. No alias; import it by relative path. |
| `package.json` | Add dependency `@fontsource-variable/inter`. It must be per app: it cannot resolve from `frontend/shared/`. |
| `src/main.tsx` | `import '@fontsource-variable/inter';` before `./index.css`. |
| `index.html` | Inline bootstrap script (§2). Player only: viewport becomes `width=device-width, initial-scale=1.0`. **Decided:** remove `maximum-scale=1.0, user-scalable=no` (WCAG 1.4.4). |

**Verify** after wiring: `npm run dev:host` serves a page whose `<html>` has `data-theme`, and
Inter loads (Network tab). Every screen will look broken at this point. That is expected: palette
classes now generate nothing.

### 4. Tokens (complete set — implement exactly; `check_contrast.mjs` re-verifies)

Ratios are against the token's intended background, measured during design.

| Token | Light | Dark | Use / contrast |
|---|---|---|---|
| `canvas` | `#f6f5f4` | `#191919` | page background |
| `surface` | `#ffffff` | `#202020` | cards, inputs, Admin main area |
| `surface-sunken` | `#efeeec` | `#252525` | table headers, segmented tracks, timer track, inactive bars |
| `border` | `#e6e6e6` | `#2f2f2f` | decorative hairlines only |
| `border-strong` | `#8f8a84` | `#7a7774` | input/checkbox/select boundaries, ≥3:1 on surface |
| `fg` | `#191918` | `#ebebea` | headings and body, ≥13:1 |
| `fg-secondary` | `#31302e` | `#d3d1cb` | secondary copy, ≥11:1 |
| `fg-muted` | `#615d59` | `#9b9a97` | labels, help text, meta; **the lowest allowed text colour** (≥5.4:1 on every paper surface) |
| `fg-disabled` | `#a39e98` | `#5a5856` | disabled controls only (WCAG-exempt); never for informative text |
| `primary` | `#0075de` | `#0075de` | filled actions; `on-primary` 4.57:1 |
| `primary-hover` | `#005bab` | `#005bab` | hover/pressed fill. Not `#2383e2` in dark, which gives about 4.0:1 under white text |
| `on-primary` | `#ffffff` | `#ffffff` | |
| `primary-subtle` | `#e8f2fc` | `#1c2b3a` | selected rows, active segmented button background |
| `link` | `#005bab` | `#529cca` | any blue *text* (links, active-tab text); 6.25 / ≥5.1 |
| `focus` | `#0075de` | `#529cca` | focus outline (≥3:1 non-text) |
| `success-fg` / `danger-fg` / `warning-fg` | `#1a7f37` / `#c62828` / `#9a4b00` | `#4cc26d` / `#ff7369` / `#ffa344` | status text; ≥4.6 on canvas, surface and own subtle |
| `success-subtle` / `danger-subtle` / `warning-subtle` | `#edf7ef` / `#fdecec` / `#fdf1e3` | `#1f3324` / `#3a1f1f` / `#3a2a14` | badge and banner fills |
| `success-solid` / `danger-solid` / `warning-solid` | `#1a7f37` / `#c62828` / `#f2c230` | same | result bars, markers, banner |
| `on-success` / `on-danger` / `on-warning` | `#ffffff` / `#ffffff` / `#191918` | same | 5.08 / 5.62 / 10.5 |
| `tile-1`…`tile-8` | red `#c4302b`, blue `#0062c4`, gold `#f2c230`, green `#18803a`, purple `#7a3fc2`, orange `#b54a00`, pink `#c0287f`, teal `#1d7d79` | same | answer tiles (stage only) |
| `on-tile-1`…`on-tile-8` | `#ffffff`, except `on-tile-3` (gold) = `#191918` | same | all ≥4.9:1 |
| `tile-edge` | `255 255 255` used at /30 | same | 2px top edge on tiles |
| `qr-plate` | `#ffffff` | `#ffffff` | white plate behind the QR code in both themes (scannability) |

**Stage overrides** (`[data-surface="stage"]`; only these change, everything else inherits):

| Token | Stage, light theme | Stage, dark theme | Contrast |
|---|---|---|---|
| `canvas` | `#213183` | `#141a45` | — |
| `surface` | `#2e3e93` | `#1e2557` | panels, cards on stage |
| `surface-sunken` | `#1a276b` | `#0f1436` | timer track, inactive bars |
| `border` / `border-strong` | `#4a589f` / `#8e98d0` | `#343d78` / `#7d86c2` | |
| `fg` / `fg-secondary` | `#ffffff` / `#e4e7fa` | same | 11.5 / 16.6 for `fg` |
| `fg-muted` | `#c7cdf2` | `#c7cdf2` | ≥5.4 on stage `surface`, 7.3 on canvas |
| `primary` / `primary-hover` / `on-primary` | `#ffffff` / `#e4e7fa` / `#213183` | same | white pill with indigo text, 11.46. Notion blue on indigo is 2.5:1, so it is not used on stage |
| `link` | `#c7cdf2` | same | |
| `focus` | `#f2c230` (gold) | same | 6.8 on indigo |
| `success-fg` / `danger-fg` / `warning-fg` | `#4cc26d` / `#ff7369` / `#ffa344` | same | ≥4.8 on indigo |

Implementer: if the contrast script flags a stage `surface` pair, darken that `surface` value; do not
lighten text.

### 5. Primitives (`src/components/ui/`, per app)

**Host and Admin: byte-identical copies** of `button`, `card`, `input`, plus new `select`,
`textarea`, `badge`, `ThemeToggle` (and `segmented` — see below). Host keeps its own `TimerBar`.
After editing, `diff` host vs admin for these files must be empty.

- **Button.**
  - Variants:
    - `primary`: `bg-primary text-on-primary hover:bg-primary-hover`
    - `secondary`: `bg-surface text-fg border border-border-strong hover:bg-surface-sunken`
    - `ghost`: `text-fg-secondary hover:bg-surface-sunken hover:text-fg`
    - `destructive`: `bg-danger-solid text-on-danger hover:opacity-90`
  - Rename the current `default` variant to `primary` and `outline` to `secondary`, and update the
    call sites.
  - Radius `rounded-md`.
  - Sizes: sm `h-8 px-3 text-sm`, md `h-10 px-4`, lg `h-12 px-6 text-lg`.
  - `disabled:bg-surface-sunken disabled:text-fg-disabled disabled:pointer-events-none` (not opacity).
  - **Remove** every `focus:outline-none`, `focus:ring-*` and `ring-offset-*`; the global rule
    handles focus.
- **Card.**
  - `rounded-lg border border-border bg-surface`, no shadow by default (Notion level 0).
  - Prop `elevated` adds `shadow-1`.
  - Header `px-6 pt-6 pb-2`, title `text-heading-3`; content `px-6 pb-6`.
- **Input / Select / Textarea.**
  - `rounded-sm border border-border-strong bg-surface text-fg placeholder:text-fg-muted px-3 h-10`.
  - Textarea uses `py-2` and no fixed height.
  - Select gets the same classes on a native `<select>`.
  - File inputs (wherever used) add
    `file:mr-3 file:rounded-sm file:border file:border-border-strong file:bg-surface-sunken file:text-fg file:px-3 file:h-8`.
- **Badge.**
  - `rounded-full px-2 py-0.5 text-eyebrow`.
  - Tones: `neutral` (`bg-surface-sunken text-fg-secondary`), `primary` (`bg-primary-subtle text-link`),
    `success`, `danger` and `warning` (each `bg-<tone>-subtle text-<tone>-fg`).
- **Segmented** (two-or-more-option toggle used by the T8 Text/Image switch, the Sessions
  tabs/format buttons and the UserDetailPage toggles).
  - Track `bg-surface-sunken rounded-md p-1`.
  - Active option `bg-surface text-fg shadow-1`, with `aria-pressed="true"`.
  - Inactive option `text-fg-muted hover:text-fg`.
  - May be a component or a documented class pattern; either way identical in host and admin.
- **ThemeToggle.**
  - A `<button>` that calls `toggleTheme()` and subscribes via `subscribe()` for its icon (lucide
    `Moon` while light, `Sun` while dark).
  - `aria-label="Switch to dark theme"` / `"Switch to light theme"`, and `aria-pressed` = is dark.
  - `h-10 w-10 rounded-md` in host/admin, `h-12 w-12 rounded-full` in player.
  - Uses the ghost styling.

**Player** (its own restyled copies):
- Button: same variants, but radius `rounded-full` (pill) and sizes md `h-12`, lg `h-14 text-lg`.
  There is no sm (every tap target is ≥48px).
- Input: `rounded-md h-14 text-xl`.
- Card: `rounded-xl`.
- ThemeToggle as above.

**TimerBar** (host and player):
- Track `bg-surface-sunken`.
- Fill `bg-success-solid` above 60% remaining, `bg-warning-solid` above 30%, `bg-danger-solid`
  below that.
- Seconds label `text-fg-secondary tabular-nums`. In the last 5s the label gets `font-bold` and
  `motion-safe:animate-pulse`, so urgency isn't colour-only.
- Add `role="timer"` and `aria-label="N seconds left"`.

**Every `<button>`, `<select>`, `<textarea>` hand-rolled in a page** with copied class strings
(GamesPage ×5, RosterPage mapping select, QuestionEditorPage selects/textarea, UserDetailPage
select/checkboxes, HomePage selects) is replaced with the primitive. Checkboxes use
`accent-primary`.

### 6. Admin (paper only, dense)

- **`App.tsx` shell:**
  - Sidebar `w-56 bg-canvas border-r border-border`, with the main area `bg-surface`.
  - NavLink, inactive: `text-fg-secondary hover:bg-surface-sunken rounded-sm px-3 h-9 text-body-sm`.
  - NavLink, active: `bg-surface-sunken text-fg font-medium` with a 3px `primary` left indicator
    (`shadow-[inset_3px_0_0_rgb(var(--primary))]` or a pseudo-element), per the Notion spec's
    `ex-app-shell-row`.
  - `ThemeToggle` in the sidebar footer above Logout.
  - Title "Buzzer Admin" uses `text-title`.
- **Pages:** wrapper `p-6 max-w-{as now}`. `h1` is `text-heading-2 text-fg`; section headings
  `text-heading-3`; errors `text-danger-fg text-sm` inside a `bg-danger-subtle rounded-md px-3 py-2`
  block.
- **Tables** (RosterPage main and wizard tables, per the Notion spec's `ex-data-table-cell`):
  - Frame `rounded-lg border border-border overflow-hidden`.
  - `thead` `bg-surface-sunken text-eyebrow uppercase text-fg-muted`.
  - Cells `px-4 py-2.5 text-body-sm`, rows `border-t border-border hover:bg-surface-sunken/60`.
  - Inactive rows: `text-fg-muted` plus the existing "inactive" Badge, **not** `opacity-50`.
- **List rows** (Courses, Games, Users, Guests): `bg-surface border border-border rounded-md px-4 py-3 hover:bg-surface-sunken`.
- **Status badges:**
  - SessionsPage `STATUS_COLORS` map: LOBBY → `neutral`, IN_PROGRESS → `success`, COMPLETED →
    `primary`, ABANDONED → `danger`.
  - UsersPage ADMIN → `primary`.
  - RosterPage active/inactive → `success` / `neutral`.
  - QuestionEditorPage type chips → `neutral`, with `rounded-sm` allowed.
- **Admin LoginPage** (outside the layout): centred `Card elevated` on `bg-canvas`, with a
  `ThemeToggle` fixed top-right.
- **T7/T8 in `QuestionEditorPage.tsx`:**
  - `ClickRegionPicker`: image `border border-border-strong rounded-md`; target marker
    `bg-danger-solid ring-2 ring-on-danger`; error `text-danger-fg`.
  - `OptionContentEditor` Text/Image switch → Segmented.
  - Thumbnails `border border-border rounded-sm`.
  - File inputs → themed `file:` classes.
  - Prompt-image Remove → ghost Button.
  - numeric_estimate labels `text-fg-secondary`.
  - Read-only previews: ✓ `text-success-fg`, ○ `text-fg-muted`, − `text-danger-fg` (glyphs kept);
    click_region thumbnail marker as in the picker.
  - Reorder chevrons `disabled:text-fg-disabled` instead of `opacity-20`.

### 7. Host

**Paper routes** (`LoginPage`, `HomePage`, `GamesPage`, `QuestionEditorPage`, `RosterPage`):
- Same treatment as Admin §6. `GamesPage`, `QuestionEditorPage` and `RosterPage` are copies of
  Admin's pages, and the T7/T8 editor items apply identically.
- HomePage nav pills → Segmented. "My Sessions" card loses its amber border: the heading uses a
  `warning` Badge, and status text becomes Badges.

**Stage routes** (`/game/:code/*`):
- **`GameLayout` root element gets `data-surface="stage"` and `min-h-screen`.**
- The corner room-code panel uses `bg-surface border border-border`.
- Its "Room Code" label goes from `text-[10px]` to `text-eyebrow` at minimum. **Rule: no text below
  20px (`text-xl`) on stage routes, except that panel's eyebrow label.**
- **Theme toggle placement:** Host `App.tsx` renders `ThemeToggle` fixed top-right (`top-4 right-4`)
  on paper routes. On stage routes, `GameLayout` renders it inside the corner panel instead.
  **Verify** where the corner panel sits (`GameLayout.tsx` ~line 235) so the two never overlap.
- **QR code:** keep `QRCodeSVG` library defaults (black on white) and change the wrapper from
  `bg-white` to `bg-qr-plate`, with `p-3 rounded-md`, in both themes.
- **Lobby:**
  - Room code `text-8xl font-black tracking-widest text-fg` in a `bg-surface border-2 border-border-strong rounded-xl` box.
  - Title `text-heading-1`; join instructions `text-title text-fg-secondary`; player count `text-heading-3`.
  - The auto-advance switch: on `bg-primary` (the white pill on stage), off `bg-surface-sunken`,
    knob `bg-on-primary`/`bg-fg`. Add `role="switch" aria-checked`.
- **Question page:**
  - Prompt uses `text-stage-question text-fg`.
  - Meta line goes `text-sm` → `text-xl text-fg-muted`; separator dots `text-fg-muted`, not slate-600.
  - Answered count `text-heading-2`.
  - Prompt image `max-h-[40vh] rounded-xl border border-border`.
  - Locked state: `warning` Badge plus text, not amber outline alone.
- **Results page:**
  - Heading `text-heading-1`, prompt `text-heading-3 text-fg-secondary`.
  - Bar label and option content `text-xl`; remove the `max-w-[8rem]` truncation (allow wrapping
    up to ~24rem).
  - Bar fills: correct `bg-success-solid` with count `text-on-success`; incorrect
    `bg-surface-sunken` with count `text-fg`; participation `bg-primary` with count `text-on-primary`.
  - The `✓ Correct` label stays as text (`text-success-fg`).
  - "No answers"/"0" `text-fg-muted`.
  - Word cloud: correct words `text-success-fg underline decoration-2`, others `text-fg-secondary`.
  - Numeric histogram: correct bucket `bg-success-solid`, others `bg-primary`.
  - **Heatmap** (`ResultsPage.tsx` ~321–363): dot colours `success-solid` / `warning-solid` /
    `primary` / `danger-solid`, keeping the inline opacity. Add a **text legend** under the image
    listing each tier with its colour swatch and count ("Full credit 12 · Partial 5 · Miss 3", or
    "Taps N" for participation). Base image `border border-border`.
- **Game over:**
  - Title `text-display-2`, stats `text-heading-3`, histogram bars `bg-primary` on `bg-surface-sunken`.
  - T/F bars: true-correct `bg-success-solid`, wrong `bg-surface-sunken` (not red-700), with the ✓
    label kept.
  - click_region tiers as in the heatmap; grading badge as a Badge.

### 8. Player

**Paper routes** (`JoinPage`, `NamePage`, `LoginPage`):
- Centred `max-w-sm` Card.
- Room-code input `text-heading-2 font-mono tracking-widest`.
- NamePage mode toggle → Segmented with `h-12` options.
- Text-only links become ghost Buttons `h-12` (fixes the ~20px and ~36px tap targets).
- Errors in a `danger-subtle` block.

**Stage routes:** `GameLayout` root gets `data-surface="stage" min-h-screen`.

**Theme toggle and top spacing:**
- Player `App.tsx` renders `ThemeToggle` fixed `top-3 right-3 z-40` on every route.
- Every page root gets `pt-16` minimum so content never sits under the toggle.
- The host-disconnected banner (`GameLayout`) becomes
  `bg-warning-solid text-on-warning text-body-sm font-semibold z-50`. It may cover the toggle
  while shown, which is accepted.

**All question screens:**
- Content in `mx-auto w-full max-w-md px-4`.
- Question label `text-eyebrow uppercase text-fg-muted`; prompt `text-title text-fg`.
- Prompt image `rounded-lg border border-border max-h-56`.

**Answer tiles (MC, T/F):**
- `rounded-2xl bg-tile-N text-on-tile-N` with a `border-t-2 border-tile-edge/30 shadow-1` raised
  edge, `min-h-16`, `font-semibold text-lg`, and `touch-action: manipulation`.
- MC uses `tile-(i % 8 + 1)` and shows a shape glyph **and** letter:

  | i % 4 | Glyph |
  |---|---|
  | 0 | ▲ |
  | 1 | ◆ |
  | 2 | ● |
  | 3 | ■ |

- T/F: True uses `tile-4` (green) with ✓ "True"; False uses `tile-1` (red) with ✗ "False". Each is
  `min-h-24 text-heading-2`.
- After submit or lock: tiles get `aria-disabled` and `saturate-50 brightness-75 cursor-not-allowed`
  (via the `filter` utilities, so the label/tile pair is unchanged). **Verify** in the contrast
  check that the dimmed state still reads, or accept it as a WCAG-exempt disabled state.
- Image options inside tiles: `rounded-sm bg-qr-plate/90 p-1` behind the image, so transparent
  PNGs read on any tile.

**Multi-select** (not tile-coloured, as today):
- Unselected `bg-surface border border-border-strong text-fg`.
- Selected `bg-primary text-on-primary` (the white pill on stage) with ✓, plus `aria-pressed`.

**Submit buttons:** Player primary Button `w-full h-14 text-heading-3` (white pill on stage).

**Fill-in and numeric inputs:** Player Input (themed `surface`, no longer light-on-dark white);
unit label `text-title text-fg-secondary`.

**click_region (`ClickRegionCapture`):**
- Canvas `rounded-lg border-2 border-border-strong`; keep its existing inline `touchAction` setting.
- Loading overlay `bg-canvas/60 text-fg-muted`.
- Tap marker `bg-danger-solid ring-2 ring-on-danger`.
- Error box `bg-danger-subtle border border-danger-solid text-danger-fg`.

**Results and GameOver:**
- Headline `text-display-2`.
- Correct `text-success-fg`, close `text-warning-fg`, incorrect `text-danger-fg`, recorded `text-link`.
- Recap rows: `bg-surface border border-border`; glyphs kept; points `text-success-fg` or
  `text-fg-muted` (no slate-600).
- Final rank `text-display-1`.

**Lobby and Feedback spinners:** `border-link border-t-transparent`, with `role="status"` and an
`aria-label`.

**Global:** add `touch-action: manipulation` to buttons/inputs in `index.css` (`button, input,
select, textarea, a { touch-action: manipulation; }`). Pinch-zoom stays enabled.

### 9. Guards, verification artefacts, screenshots

**`scripts/check_ui_tokens.sh`** (+ root `package.json` script `check:ui`) fails (non-zero exit,
listing file:line) on:
- the regex
  `\b(bg|text|border|ring|ring-offset|from|via|to|divide|placeholder|outline|fill|stroke|accent|decoration|shadow)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b`
  in `frontend/*/src/**/*.{ts,tsx,css}`;
- any `#[0-9a-fA-F]{3,8}\b` or `rgba?\(` in the same files;
- any `dark:` variant.

`frontend/shared/theme/tokens.css` is the only exempt file. `CLAUDE.md` files are not scanned.

**`scripts/check_contrast.mjs`** (+ `check:contrast`, Node, no dependencies):
- Parses `tokens.css` into four token sets: light, dark, stage-light, stage-dark.
- Computes WCAG 2.1 ratios for a declared pair list:
  - text pairs (≥4.5): `fg`, `fg-secondary`, `fg-muted`, `link`, and each `*-fg` against `canvas`,
    `surface`, `surface-sunken` and its own `*-subtle`; `on-primary`/`primary`;
    `on-primary`/`primary-hover`; each `on-*`/`*-solid`; each `on-tile-N`/`tile-N`;
  - non-text pairs (≥3.0): `border-strong`/`surface`; `focus` against `canvas` and `surface`.
- Prints a table and exits non-zero on any failure.
- Commit its output as `docs/ui/contrast-report.md`.

**Shot list:** manual capture by the user. PNG, browser at 100% zoom.

| File stem | App / screen | Viewport |
|---|---|---|
| `player-join` | Player `/join` | 390×844 |
| `player-question-mc` | MC question **with image options** | 390×844 |
| `player-question-click-region` | click_region with a tap placed | 390×844 |
| `player-results` | per-question result | 390×844 |
| `host-home` | Host `/home` | 1920×1080 |
| `host-lobby` | lobby with QR and a few players | 1920×1080 |
| `host-question` | question with a prompt image | 1920×1080 |
| `host-results-click-region` | results heatmap with legend | 1920×1080 |
| `host-question-editor` | editor with a click_region question open | 1920×1080 |
| `admin-sessions` | `/sessions` | 1440×900 |
| `admin-roster` | a course roster table | 1440×900 |
| `admin-question-editor` | editor with an image-option MC open | 1440×900 |

- **Folders:** `docs/ui/before/<stem>.png` (dark, pre-T9), `docs/ui/after/light/<stem>.png` and
  `docs/ui/after/dark/<stem>.png`.
- **Index:** add `docs/ui/README.md` listing each stem with before | after-light | after-dark links.
  The T10 individual document references it.
- Use any game that contains MC-with-image-options and click_region questions; create one in Admin
  if no sample game has both.

### 10. Implementation order

0. Before-screenshots (§0).
1. Config emit fix (§1).
2. Shared theme folder (§2) and app wiring (§3). Apps now look broken.
3. Primitives per app (§5).
4. Migrate Admin (§6), then Host paper, then Host stage (§7), then Player (§8). After each app:
   `npm run build` and `scripts/check_ui_tokens.sh` scoped to that app.
5. Guards fully green, contrast report committed (§9).
6. Manual verification (below), then after-screenshots.
7. Context-hierarchy sync (per `.claude/rules/context-sync.md`; edit stale lines only):
   - `frontend/CLAUDE.md`: "share nothing" is no longer true (`shared/theme/`); the config table
     changes (preset, `fs.allow`, Inter); the emitted-config note.
   - each `src/CLAUDE.md`: `index.css`; theme bootstrap; Player viewport.
   - each `components/CLAUDE.md`: new primitives, renamed Button variants, ThemeToggle.
   - each `pages/CLAUDE.md` where layout/stage notes change.

## Verification

- [ ] `npm run build` green for all three apps; no emitted `tailwind.config.js` / `vite.config.js`.
- [ ] `npm run check:ui` and `npm run check:contrast` exit 0; `docs/ui/contrast-report.md` committed.
- [ ] `diff` host vs admin for `button`, `card`, `input`, `select`, `textarea`, `badge`,
      `ThemeToggle` (and `segmented` if a component) is empty.
- [ ] Fresh profile / cleared storage, OS set to dark → each app opens dark; OS light → light. No
      flash of the other theme on hard reload.
- [ ] With nothing stored, flipping the OS theme live switches an open app.
- [ ] Click the toggle → theme flips, `localStorage['buzzer-theme']` is set, reload keeps it, and
      flipping the OS no longer changes it.
- [ ] Under nginx (`:8080`), a second tab of another app follows a toggle (`storage` event).
- [ ] Keyboard only, in both themes: Tab through every route of every app; every interactive element
      shows the focus outline (blue on paper, gold on stage); no mouse-click focus rings.
- [ ] Player at 390px: no horizontal scroll, every tap target ≥48px, pinch-zoom works.
- [ ] Host at 1920×1080 on a projector or TV from ~8 m, both themes: question, room code, counts and
      legend readable; dark paper and dark stage visibly distinct.
- [ ] Every T7/T8 surface listed in §6–§8 inspected in both themes.
- [ ] `\u` escape lines: `git diff` shows only class-attribute changes on those lines.
- [ ] Shot list complete in `docs/ui/` with `README.md` index.

## Known open risks

- **Big-bang migration.** Replacing `theme.colors` breaks every screen between steps 2 and 4, so T9
  cannot merge in parts. That is the intended trade-off: nothing can hide. Mitigation: build and
  the scoped guard after each app.
- **Focus double-up.** Any `focus:ring-*` left behind draws on top of the global outline; the
  migration must strip them. The grep for `focus:ring` should be empty at the end.
- **Dark paper vs dark stage** (`#191919` vs `#141a45`) differ mainly by hue. If they read alike on
  a real projector, raise the stage indigo saturation (adjust stage `canvas`/`surface` only and re-run
  the contrast check).
- **The stage reinterprets the Notion spec's "one night band"** as "the whole gameplay route". This
  is a deliberate product call: gameplay is the hero moment.
- **New cross-app coupling.** All three apps now depend on `../shared/theme` (`fs.allow`, tsconfig
  include, relative imports). Building one app outside the repo breaks. The Dockerfile copies all of
  `frontend/`, so that path is fine (**Confirmed**).
- **Shared `localStorage` under nginx** (one origin): a toggle in Admin changes the Host projector in
  the same browser. In Vite dev (separate ports) that won't happen, so dev and prod differ.
- **No path back to "follow OS"** after a manual toggle, short of clearing storage. Accepted.
- **Pinch-zoom enabled:** a stray pinch can zoom mid-question. This is the accessible trade-off.
- **Tiles vs stage are only ~2:1** apart. Identity rests on the raised edge, glyph and letter, not
  on the tile/background contrast; check this visually.
- **Tailwind `borderRadius` replacement** changes the meaning of `rounded-lg` / `rounded-xl` in any
  file the implementer forgets to revisit. Every file is in scope anyway; the screenshot pass
  catches stragglers.
