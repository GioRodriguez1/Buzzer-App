# T9 — UI Look-and-Feel & Theming

> Spec produced by the Elephant design-discussion process (2026-10-03). Labels used below:
> **Confirmed** = verified against source during design; **Decided** = a call this document makes
> and explains; **Verify** = something the implementer must check in the code before acting, because
> design did not read that exact spot.
>
> **Status:** Goldfish test 1 run 2026-10-03. Its findings (C1–C10 plus minors) are folded in; see
> [Revision log](#revision-log-goldfish-test-1). Needs a second Goldfish test before implementation.
> All contrast ratios in this document were recomputed with the WCAG 2.1 relative-luminance formula
> during the revision.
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
6. **Two guard scripts, both dependency-free Node (`.mjs`)** so they run identically on macOS
   (bash 3.2, BSD/ugrep `grep`), Linux and CI: one rejects raw palette utilities, colour literals,
   `dark:` variants and leftover focus rings; one computes WCAG contrast for every declared token
   pair in all four token sets. Together with `npm run build`, these are the safety net (there are
   no frontend tests).
7. **`cn()` learns the new class names.** Each app's `tailwind-merge` is configured with the custom
   font sizes and shadows, or it silently deletes colour classes (see §3a).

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
| Bash + `grep` token guard | `frontend/*/src/**/*` needs bash 4 `globstar`; macOS ships bash 3.2 (**Confirmed**), where `**` silently stops recursing, and `grep` flavours differ (this machine's `grep` is ugrep). A Node script has one behaviour everywhere. |
| Arbitrary `shadow-[inset_…_rgb(var(--primary))]` nav indicator | Contains `rgb(`, which the literal guard must reject. A `before:` pseudo-element with `bg-primary` gives the same 3px bar with no literal. |
| `noEmit` on `tsconfig.node.json` | A project referenced by `tsconfig.json` may not disable emit (TS6310). Redirecting `outDir` keeps `composite` valid and keeps emitted JS away from the sources. |
| Use the Notion spec's colours verbatim | Measured failures: `#0075de` as text on `#f6f5f4` is 4.19:1; `ink-faint` `#a39e98` is 2.4–2.7:1; sticker colours under white text are 2.4–3.8:1; the input hairline is about 1.3:1 (fails WCAG 1.4.11's 3:1 for input boundaries). The token table corrects each of these. |

## Scope boundary (Decided — this MR contains T9 only)

**In:** tokens, both themes, toggle/persistence, typography, spacing and hierarchy, primitives,
contrast fixes, focus states, `color-scheme`, colour-independent cues *on surfaces T9 restyles*
(tile glyphs, heatmap legend, ✓ labels), context-fit sizing, the Player zoom unlock,
`aria-label`/`aria-pressed` on the new toggle, the `tailwind-merge` configuration in each
`src/lib/utils.ts` (§3a), the stage wrapper element in both `GameLayout`s, the guard scripts,
screenshots, and the context-hierarchy sync.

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
- **Confirmed** current state: all three `tsconfig.node.json` files are identical (`composite: true`,
  no `outDir`/`rootDir`, `include: ["vite.config.ts", "tailwind.config.ts"]`), and each
  `tsconfig.json` has `references: [{ "path": "./tsconfig.node.json" }]`. `composite` must therefore
  stay on, and `noEmit` is not an option (TS6310: a referenced project may not disable emit).
- Replace each `tsconfig.node.json` with exactly this (all three identical):

  ```json
  {
    "compilerOptions": {
      "target": "ES2022",
      "lib": ["ES2023"],
      "module": "ESNext",
      "skipLibCheck": true,
      "moduleResolution": "bundler",
      "allowSyntheticDefaultImports": true,
      "strict": true,
      "composite": true,
      "rootDir": "..",
      "outDir": "./node_modules/.tmp/tsconfig-node",
      "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.node.tsbuildinfo"
    },
    "include": ["vite.config.ts", "tailwind.config.ts", "../shared/theme/tailwind-preset.ts"]
  }
  ```

  - `rootDir: ".."` (= `frontend/`) is required because `composite` defaults `rootDir` to the
    tsconfig's own folder, and including `../shared/theme/tailwind-preset.ts` would otherwise fail
    with TS6059 ("file is not under rootDir").
  - `outDir` inside the app's own `node_modules/.tmp/` means emitted `vite.config.js`,
    `tailwind.config.js` and `shared/theme/tailwind-preset.js` land at
    `frontend/<app>/node_modules/.tmp/tsconfig-node/{<app>,shared/theme}/…`. Nothing is written next
    to any source file, so no `.js` can shadow a `.ts` again, and the three apps never write into
    each other's folders.
  - `tsconfig.tsbuildinfo` (from `tsconfig.json`) stays where it is: it is git-ignored
    (`*.tsbuildinfo`, **Confirmed**) and is not a module anything resolves.
- **Acceptance:** after `npm run build` from the repo root, the build is green, and none of these
  exist: `frontend/<app>/{tailwind,vite}.config.{js,d.ts}`, `frontend/<app>/tsconfig.node.tsbuildinfo`,
  any `frontend/shared/theme/*.js` or `*.d.ts`.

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
  - Scopes 3 and 4 must each declare **every token listed in the §4 stage table**, even where the
    value equals the other theme's. Tokens not in that table inherit from the `<html>` theme scope.
    That inheritance is intentional *only* for `*-solid`, `on-*`, `tile-*`, `on-tile-*`, `tile-edge`,
    `qr-plate` and the shadows. Any other token used on stage must appear in the stage table.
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
  - `input::placeholder, textarea::placeholder { color: rgb(var(--fg-muted)); opacity: 1; }`.
    Preflight hard-codes the placeholder colour as `theme('colors.gray.400', #9ca3af)`, so once
    `gray` no longer exists it falls back to the literal gray. This selector must match preflight's
    exactly (same specificity) and wins because custom `@layer base` CSS is emitted after preflight.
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
- **Defaults that replacing `theme.colors` would otherwise break** (Tailwind 3.4 derives each from
  `colors.gray.*` / `colors.blue.*` with a literal fallback):
  - `theme.extend.borderColor: { DEFAULT: 'rgb(var(--border) / <alpha-value>)' }`. This feeds
    preflight's `* { border-color: … }`, bare `border`/`border-t`/… classes, and the default
    `divide-*` colour. Without it every bare `border` turns `currentColor` (an fg-coloured line);
    there are ~92 bare `border` usages today (**Confirmed** by grep).
  - `theme.extend.ringColor: { DEFAULT: 'rgb(var(--focus) / <alpha-value>)' }`. Without it a bare
    `ring` falls back to the literal `#3b82f6`.
  - Placeholder colour: handled in `tokens.css` (above), because preflight reads it from
    `colors.gray.400` directly, not from a configurable key.
- No `darkMode` key: `dark:` variants are not used.
- **No imports, no type annotations** (`tailwindcss` types cannot resolve from `frontend/shared/`).
  Export a plain object: `const preset = { … }; export default preset;`. Each app's
  `tailwind.config.ts` adds the type at the use site: `presets: [preset as unknown as Partial<Config>]`
  (`Config` imported from `tailwindcss` there). The double cast is deliberate: the inferred type of
  `fontSize` tuples (`(string | {…})[]`) is not assignable to Tailwind's tuple type, and a single
  `as` can fail with TS2352.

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
- Import path from `src/components/ui/ThemeToggle.tsx` (all three apps, same depth):
  `import { subscribe, toggleTheme, getTheme } from '../../../../shared/theme/theme';`

**Inline bootstrap in each app's `index.html` `<head>`**, before any stylesheet or module script:
a ~6-line IIFE with the same resolution logic (try/catch storage → matchMedia → set
`data-theme`). It must be inline to avoid a flash of the wrong theme, so it is duplicated ×3 on
purpose. Keep the key name and values identical to `theme.ts`.

### 3. Wiring each app (same in host, player, admin)

| File | Change |
|---|---|
| `src/index.css` | Keep the three `@tailwind` directives. Add `@import '../../shared/theme/tokens.css';` as the **first** line (CSS `@import` must precede other rules). Remove the `body` background/colour hex rules. Player keeps `-webkit-tap-highlight-color: transparent`. |
| `tailwind.config.ts` | `import preset from '../shared/theme/tailwind-preset'` and `presets: [preset as unknown as Partial<Config>]` (see §2 for why the cast). Remove the local `fontFamily` extend (the preset owns it). `content` unchanged. |
| `tsconfig.node.json` | Replaced wholesale with the §1 JSON (adds `rootDir`, `outDir`, `tsBuildInfoFile`, and the preset to `include`). |
| `tsconfig.json` | `include: ["src", "../shared/theme/theme.ts"]`: only `theme.ts`, not the whole folder, so the preset is compiled once (by `tsconfig.node.json`). This project is `noEmit` and not `composite`, so no `rootDir` change is needed here. |
| `vite.config.ts` | `server.fs.allow: ['..']`, so dev can serve `../shared/theme/theme.ts`. No alias; import it by relative path. |
| `package.json` + `package-lock.json` | Add dependency `@fontsource-variable/inter` via `npm install --prefix frontend/<app> @fontsource-variable/inter`, and commit **both** files (the Docker build installs from the lockfile). It must be per app: it cannot resolve from `frontend/shared/`. |
| `src/lib/utils.ts` | `tailwind-merge` configuration, §3a. |
| `src/main.tsx` | `import '@fontsource-variable/inter';` before `./index.css`. |
| `index.html` | Inline bootstrap script (§2). Player only: viewport becomes `width=device-width, initial-scale=1.0`. **Decided:** remove `maximum-scale=1.0, user-scalable=no` (WCAG 1.4.4). |

**Verify** after wiring: `npm run dev:host` serves a page whose `<html>` has `data-theme`, and
Inter loads (Network tab). Every screen will look broken at this point. That is expected: palette
classes now generate nothing.

### 3a. `tailwind-merge` configuration (all three apps, blocking)

**Confirmed:** every app's `cn()` is `twMerge(clsx(inputs))`, and the installed `tailwind-merge` is
2.6.1 (`^2.5.2` in each `package.json`). `tailwind-merge` 2.x files a `text-*` class under font
size only for T-shirt names (`text-sm` … `text-9xl`) or arbitrary lengths. Any other `text-*`,
such as `text-heading-3`, it treats as a **text colour**, so it removes an earlier colour class.
Example: Player Submit is `<Button className="w-full h-14 text-heading-3">`, and without this config
it loses the variant's `text-on-primary`. The label then inherits `fg` (white) on the white stage
pill and is invisible. `shadow-1` / `shadow-2` would likewise be read as shadow *colours*.

In each app's `src/lib/utils.ts`, replace the `twMerge` import and `cn` with:

```ts
import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['display-1', 'display-2', 'heading-1', 'heading-2', 'heading-3', 'title', 'body', 'body-sm', 'caption', 'eyebrow', 'stage-question'] }],
      shadow: [{ shadow: ['1', '2'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
```

- The font-size list must be exactly the custom names in `tailwind-preset.ts`'s `fontSize`. Add a
  one-line comment in both files pointing at the other.
- Host and Admin `utils.ts` stay byte-identical. Player keeps `isTokenExpired` below `cn`
  unchanged.
- Colour token names (`text-fg`, `bg-surface-sunken`, `border-border-strong`, `ring-on-danger`…) and
  the radius names (`none`, `xs`…`2xl`, `full`) need no config: tailwind-merge already accepts any
  colour value and those T-shirt radius names.
- **Acceptance:** in the browser, the rendered Player Submit button's `class` contains both
  `text-on-primary` and `text-heading-3`.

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
| `success-fg` / `danger-fg` / `warning-fg` | `#187534` / `#c62828` / `#9a4b00` | `#4cc26d` / `#ff7369` / `#ffa344` | status text; ≥4.5 on `canvas`, `surface`, `surface-sunken` and own `*-subtle`. Light `success-fg` was `#1a7f37`, which is 4.38 on `surface-sunken`; `#187534` gives 5.31 / 5.78 / 4.99 / 5.27. `success-solid` stays `#1a7f37`. |
| `success-subtle` / `danger-subtle` / `warning-subtle` | `#edf7ef` / `#fdecec` / `#fdf1e3` | `#1f3324` / `#3a1f1f` / `#3a2a14` | badge and banner fills |
| `success-solid` / `danger-solid` / `warning-solid` | `#1a7f37` / `#c62828` / `#f2c230` | same | result bars, markers, banner |
| `on-success` / `on-danger` / `on-warning` | `#ffffff` / `#ffffff` / `#191918` | same | 5.08 / 5.62 / 10.5 |
| `tile-1`…`tile-8` | red `#c4302b`, blue `#0062c4`, gold `#f2c230`, green `#18803a`, purple `#7a3fc2`, orange `#b54a00`, pink `#c0287f`, teal `#1d7d79` | same | answer tiles (stage only) |
| `on-tile-1`…`on-tile-8` | `#ffffff`, except `on-tile-3` (gold) = `#191918` | same | all ≥4.9:1 |
| `tile-edge` | `255 255 255` used at /30 | same | 2px top edge on tiles |
| `qr-plate` | `#ffffff` | `#ffffff` | white plate behind the QR code in both themes (scannability) |

**Stage overrides** (`[data-surface="stage"]` and `[data-theme="dark"] [data-surface="stage"]`).
Both scopes declare every row below. Everything not listed inherits, per the rule in §2.

| Token | Stage, light theme | Stage, dark theme | Contrast (stage-light / stage-dark) |
|---|---|---|---|
| `canvas` | `#213183` | `#141a45` | — |
| `surface` | `#2e3e93` | `#1e2557` | panels, cards on stage |
| `surface-sunken` | `#1a276b` | `#0f1436` | timer track, inactive bars |
| `border` / `border-strong` | `#4a589f` / `#8e98d0` | `#343d78` / `#7d86c2` | `border-strong` vs surface 3.39 / 4.16, vs canvas 4.12 / 4.80 |
| `fg` / `fg-secondary` | `#ffffff` / `#e4e7fa` | same | `fg` on canvas 11.46 / 16.62, on surface 9.43 / 14.41 |
| `fg-muted` | `#c7cdf2` | same | lowest: 4.71 on stage-light `primary-subtle`; 6.0 on stage-light surface |
| `fg-disabled` | `#8b94c9` | `#6e77b0` | disabled only (WCAG-exempt); on `surface-sunken` (the disabled-button fill) 4.64 / 4.20. Was inheriting paper `#a39e98` / `#5a5856`. |
| `primary` / `primary-hover` / `on-primary` | `#ffffff` / `#e4e7fa` / `#213183` | same | white pill with indigo text, 11.46. Notion blue on indigo is 2.5:1, so it is not used on stage |
| `primary-subtle` | `#3d4ea8` | `#2b3473` | `fg` 7.36 / 11.40, `link`/`fg-muted` 4.71 / 7.30. Was inheriting paper `#e8f2fc` (white text on it: 1.13). |
| `link` | `#c7cdf2` | same | see `fg-muted` |
| `focus` | `#f2c230` (gold) | same | canvas 6.84 / 9.92, surface 5.63 / 8.60 |
| `success-fg` | `#6fdc8c` | same | canvas 6.71 / 9.73, surface 5.52 / 8.43, sunken 7.95 / 10.47, own subtle 6.73 / 8.15 |
| `danger-fg` | `#ffa198` | same | canvas 5.90 / 8.55, surface 4.85 / 7.41, sunken 6.99 / 9.20, own subtle 6.61 / 7.90 |
| `warning-fg` | `#ffb766` | same | canvas 6.67 / 9.67, surface 5.49 / 8.38, sunken 7.90 / 10.41, own subtle 6.85 / 8.22 |
| `success-subtle` | `#173d52` | `#11303a` | (see `success-fg`). Was inheriting paper `#edf7ef` (2.07 with the old stage fg). |
| `danger-subtle` | `#4a2153` | `#3a1838` | (see `danger-fg`). Was inheriting paper `#fdecec` (2.32). |
| `warning-subtle` | `#45304d` | `#352638` | (see `warning-fg`). Was inheriting paper `#fdf1e3` (1.78). |

Why the stage status colours changed: the earlier `#4cc26d` / `#ff7369` / `#ffa344` measured
`success-fg` on stage-light surface 4.15, `danger-fg` on stage-light canvas 4.32 and on surface 3.55.
These are both failures, and darkening `surface` could not fix the `canvas` failure. The new values
are lighter tints of the same hues and pass on every stage background in both themes.

Implementer: implement these values exactly. If `check_contrast.mjs` nonetheless flags a stage pair,
lighten the stage `*-fg` / `fg-muted` / `link` token or darken the stage `*-subtle` /
`primary-subtle` token involved. Never change a paper value to fix a stage pair, and re-run the
script after the fix.

**Expected `check_contrast.mjs` result with this table:** 180 pairs (45 per set × 4 sets), 0
failures. The lowest text pair is `on-primary`/`primary` 4.57 (both paper themes); stage-light
lowest is 4.71 (`fg-muted`/`primary-subtle`), stage-dark lowest 4.93 (`on-tile-8`/`tile-8`). The
lowest non-text pair is light `border-strong`/`canvas` 3.14.

**Disabled tiles** (`saturate-50 brightness-75`, computed with the CSS filter matrices): label/tile
ratios become tile-1 5.62, tile-2 5.46, tile-3 6.02, tile-4 4.56, tile-5 5.51, tile-6 5.02,
tile-7 5.63, tile-8 4.41. Disabled controls are exempt under WCAG 1.4.3, so this is **Decided:
accepted as exempt**, not added to the script. It is recorded here so the §8 "Verify" needs no
further action.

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
  - Sizes: sm `h-8 px-3 text-sm`, md `h-10 px-4`, lg `h-12 px-6 text-lg`, **xl `h-14 px-8 text-xl`**
    (new; used on Host stage routes only, where every button must be `xl`, see §7. It exists in
    Admin too only because the files are byte-identical).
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
  - `rounded-full`, plus a `size` prop: `sm` (default) `px-2 py-0.5 text-eyebrow`; `lg`
    `px-3 py-1 text-xl font-semibold` (Host stage routes only, §7).
  - Tones: `neutral` (`bg-surface-sunken text-fg-secondary`), `primary` (`bg-primary-subtle text-link`),
    `success`, `danger` and `warning` (each `bg-<tone>-subtle text-<tone>-fg`). Every tone passes on
    stage too, because the stage now defines its own `*-subtle` and `primary-subtle` (§4).
- **Segmented** (two-or-more-option toggle used by the T8 Text/Image switch, the Sessions
  tabs/format buttons, the UserDetailPage toggles, the Player NamePage mode toggle and the Host
  HomePage nav pills).
  - Track `bg-surface-sunken rounded-md p-1`.
  - Active option `bg-surface text-fg shadow-1`. Inactive option `text-fg-muted hover:text-fg`.
  - **ARIA depends on what the option is:**
    - a `<button>` that switches state (Text/Image, Sessions filter and format, HOST/PLAYER, NamePage
      mode): `aria-pressed="true"` on the active option and `"false"` on the others;
    - a navigation link (Host HomePage pills: Play / Manage Games / Roster): **no** `aria-pressed`.
      The active link gets `aria-current="page"`, which `NavLink` sets automatically. If a plain
      `Link` is used, set it by hand.
  - May be a component or a documented class pattern; either way identical in host and admin.
- **ThemeToggle.**
  - A `<button type="button">` that calls `toggleTheme()` and subscribes via `subscribe()` for its
    state.
  - **ARIA (Decided):** a fixed accessible name plus a pressed state, never a name that changes:
    `aria-label="Dark theme"` and `aria-pressed={isDark}`. A screen reader then says "Dark theme,
    toggle button, pressed / not pressed". (A changing label combined with `aria-pressed` would say
    "Switch to light theme, pressed", which contradicts itself.) No `title` attribute.
  - Visible icon (`aria-hidden="true"`): lucide `Moon` while light, `Sun` while dark.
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
- Seconds label `text-fg-secondary tabular-nums`, sized **`text-heading-3` in Host** (stage rule,
  §7) and **`text-body font-semibold` in Player**. In the last 5s the label gets `font-bold` and
  `motion-safe:animate-pulse`, so urgency isn't colour-only.
- Bar height: Host `h-6` (unchanged), Player `h-4` (unchanged).
- Add `role="timer"` and `aria-label="N seconds left"`.

**Canvas API colours (Confirmed: none exist).**
- The only canvas 2D call in the frontends is Player `ClickRegionCapture`'s
  `getContext('2d')?.drawImage(…)` (`player/src/pages/game/QuestionPage.tsx:77`), which paints the
  image and no colour.
- Every marker is a DOM element styled with classes: Player tap marker (`QuestionPage.tsx:114–118`),
  editor target marker and preview marker (`QuestionEditorPage.tsx:389`, `:1258`, host and admin),
  and heatmap dots (`colorFor(tier)` class strings, host `ResultsPage.tsx:346`). The class changes in
  §6–§8 therefore cover all of them.
- There are no inline colour styles (`style={{ color/background… }}`) in any app (**Confirmed** by
  grep), only position, size and opacity.
- **Rule:** T9 adds no canvas fills or strokes. If a later change truly must paint a token colour
  into a canvas, read it from a token-styled DOM element, for example
  `ctx.fillStyle = getComputedStyle(markerEl).backgroundColor`, where `markerEl` is a hidden element
  with `bg-danger-solid` *inside the same surface*, so stage values apply. Never write a literal or an
  `rgb(` template. The guard has no canvas exemption.

**Every `<button>`, `<select>`, `<textarea>` hand-rolled in a page** with copied class strings
(GamesPage ×5, RosterPage mapping select, QuestionEditorPage selects/textarea, UserDetailPage
select/checkboxes, HomePage selects) is replaced with the primitive. Checkboxes use
`accent-primary`.

### 6. Admin (paper only, dense)

- **`App.tsx` shell:**
  - Sidebar `w-56 bg-canvas border-r border-border`, with the main area `bg-surface`.
  - NavLink, inactive: `text-fg-secondary hover:bg-surface-sunken rounded-sm px-3 h-9 text-body-sm`.
  - NavLink, active: `bg-surface-sunken text-fg font-medium` with a 3px `primary` left indicator,
    per the Notion spec's `ex-app-shell-row`. The indicator is **a pseudo-element, exactly:**
    `relative` on every NavLink, plus on the active one
    `before:absolute before:left-0 before:inset-y-1.5 before:w-[3px] before:rounded-full before:bg-primary`.
    (Tailwind's `before:` variant supplies `content: ''`.) Do not use an arbitrary
    `shadow-[…rgb(var(--primary))]` value: it contains `rgb(` and fails the guard.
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
- HomePage nav pills → Segmented (link variant: `aria-current`, not `aria-pressed`). "My Sessions"
  card loses its amber border: the heading uses a `warning` Badge, and status text becomes Badges.
- **Top clearance for the toggle:** the outermost element of every Host paper page (`LoginPage`,
  `HomePage`, `GamesPage`, `QuestionEditorPage`, `RosterPage`) gets `pt-16` at minimum, replacing
  any smaller top padding on that element. Right-aligned header actions (**Confirmed**: HomePage
  Sign Out at `HomePage.tsx:193`, GamesPage header `:149`, RosterPage header `:301`) then sit below
  the fixed toggle at every viewport width, not only on wide screens where the centred container
  happens to clear it.

**Theme toggle placement and routing (Host):**
- **Paper routes:** Host `App.tsx` defines a small component, `PaperThemeToggle`, rendered as a
  sibling of `<Routes>` *inside* `<BrowserRouter>` (it needs router context; **Confirmed**:
  `App.tsx` itself creates the `BrowserRouter`, so `App` cannot call router hooks).
  - It calls `useMatch('/game/:code/*')`. If that matches, it returns `null`. Otherwise it renders
    `<div className="fixed top-4 right-4 z-40"><ThemeToggle /></div>`.
  - `useMatch` patterns are relative to the router `basename`, so this works under `/host/`.
  - The result: exactly one toggle on `/login`, `/home`, `/games`, `/games/:id/questions`,
    `/courses/:id/roster` and the `*` redirect, and none from `App` on `/game/*`.
- **Stage routes, normal branch:** `GameLayout` renders `ThemeToggle` as the last row inside the
  corner panel. **Confirmed:** the panel is `fixed bottom-4 right-4` (`GameLayout.tsx:235`), so it
  cannot collide with anything at the top.
- **Stage routes, error branch:** that branch has no corner panel, so `GameLayout` renders
  `<div className="fixed top-4 right-4 z-40"><ThemeToggle /></div>` itself.

**Stage routes** (`/game/:code/*`):
- **Stage wrapper, every render branch.** **Confirmed** current shape: Host `GameLayout` has two
  returns. The error branch (`GameLayout.tsx:214`) returns a `div`. The normal branch (`:228`)
  returns `<GameContext.Provider>` wrapping `<Outlet />` and the fixed corner panel, with **no DOM
  wrapper element**. Change both so that everything they render is inside one
  `<div data-surface="stage" className="min-h-screen">`. In the normal branch, put the div inside
  the Provider, around `<Outlet />` and the panel. Fixed-position children still get the stage
  tokens, because custom properties inherit through the DOM, not the layout.
  - **Rule:** no `GameLayout` render path, now or later, may return markup outside that wrapper.
    The error screen's message becomes `text-heading-3 text-danger-fg`, and its raw
    `<button className="text-indigo-400 underline">` becomes `<Button variant="secondary" size="xl">`.
- The corner room-code panel uses `bg-surface border border-border rounded-xl p-3 shadow-2`
  (replacing `bg-slate-900/90 … backdrop-blur-sm`).
- **Stage typography rule (resolves the earlier contradiction).** On stage routes, all text is at
  least 20px (`text-xl`). There is **exactly one exception**: the corner panel's "Room Code" label,
  `text-eyebrow uppercase text-fg-muted` (was `text-[10px]`). Everything else follows from the rule:

  | Element | Size |
  |---|---|
  | Every `Button` on stage (Start Game, Lock/Unlock, Show Results, Next Question / Show Final Results, New Game, error "Back to Home") | `size="xl"` (`h-14 px-8 text-xl`) |
  | Every `Badge` on stage (question Locked, GameOver grading badge) | `size="lg"` (`text-xl`) |
  | `TimerBar` seconds label | `text-heading-3` (§5) |
  | Corner panel room code (was `text-lg`) | `text-heading-3 font-mono font-black tracking-widest` |
  | Lobby join URL, auto-advance switch label, player names (if listed) | `text-xl` |
  | Question meta line, results bar labels/option content, heatmap legend, "No answers"/"0" | `text-xl` |
  | GameOver per-question breakdown rows (`QuestionCard`, `AnswerBar` labels, `OptionDisplay` text) | `text-xl`; thumbnails may stay their current pixel size |
  | Headings | as listed per page below (all ≥ `text-heading-3` = 22px) |

  Check: in DevTools, no element on a stage route has a computed `font-size` below 20px except
  that one label.
- **QR code (both instances):** keep `QRCodeSVG` library defaults (black on white). Change **both**
  wrappers from `bg-white` to `bg-qr-plate`: the lobby QR (`p-3 rounded-md`) and the corner-panel
  QR (**Confirmed** `bg-white rounded-lg p-1.5` at `GameLayout.tsx:236`, becoming
  `bg-qr-plate rounded-md p-1.5`). This applies in both themes.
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
  - Locked state: `warning` Badge (`size="lg"`) plus text, not amber outline alone. On stage this is
    `#ffb766` on `#45304d` (6.85) or `#352638` (8.22).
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
  - click_region tiers as in the heatmap; grading badge as a `Badge size="lg"`.

### 8. Player

**Paper routes** (`JoinPage`, `NamePage`, `LoginPage`):
- Centred `max-w-sm` Card.
- Room-code input `text-heading-2 font-mono tracking-widest`.
- NamePage mode toggle → Segmented with `h-12` options.
- Text-only links become ghost Buttons `h-12` (fixes the ~20px and ~36px tap targets).
- Errors in a `danger-subtle` block.

**Stage routes: stage wrapper in every render branch.** **Confirmed** current shape: Player
`GameLayout` has two render returns. The error branch (`GameLayout.tsx:181`, shown when
`error && phase !== 'gameover'`) returns a `div`. The normal branch (`:193`) returns
`<GameContext.Provider>` wrapping the host-disconnected banner and `<Outlet />`, with no DOM
wrapper. The missing/expired-token and missing-code redirects (`:65–75`) run inside a `useEffect`
and are not separate render branches.
- Both returns render everything inside one `<div data-surface="stage" className="min-h-screen">`.
  In the normal branch, the div sits inside the Provider, around the banner and `<Outlet />`.
- Same rule as Host: no render path may return markup outside that wrapper.
- Error branch: message `text-title text-danger-fg`. The raw `Back to Join` button becomes
  `<Button variant="secondary">`. The Player `ThemeToggle` stays visible because `App.tsx` renders
  it on every route.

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
  (via the `filter` utilities, so the label/tile pair dims together). Dimmed ratios are 4.41–6.02,
  computed in §4. **Decided:** accepted as a WCAG-exempt disabled state, with no further check.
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
- Tap marker `bg-danger-solid ring-2 ring-on-danger` (a DOM `div`, not canvas-drawn; see §5).
- Image-load error box (**Confirmed** `QuestionPage.tsx:92–98`):
  `bg-danger-subtle border border-danger-solid text-danger-fg`. Title `text-body font-semibold`,
  detail line `text-body-sm` (was `text-xs`). On stage this is `#ffa198` on `#4a2153` (6.61) or
  `#3a1838` (7.90). With the old inherited paper fill it was 2.32.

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

**`scripts/check_ui_tokens.mjs`** (Node ≥ 18, built-ins only: `node:fs`, `node:path`; no shell
globbing, no `grep`, so it behaves the same on macOS bash 3.2, Linux and CI).
- Root `package.json` scripts: `"check:ui": "node scripts/check_ui_tokens.mjs"` and
  `"check:contrast": "node scripts/check_contrast.mjs"`.
- **Files scanned:** walk `frontend/host/src`, `frontend/player/src` and `frontend/admin/src`
  recursively with `fs.readdirSync(…, { withFileTypes: true })`, skipping any `node_modules`, and
  take files ending `.ts`, `.tsx` or `.css`. Also scan `frontend/shared/theme/theme.ts`.
  - Optional argument: `node scripts/check_ui_tokens.mjs host|player|admin` scans only that app's
    `src` (for the per-app step in §10).
  - **Not scanned:** `frontend/shared/theme/tokens.css` (the one place literals live), and
    `frontend/shared/theme/tailwind-preset.ts` (it must contain `rgb(var(--…) / <alpha-value>)` by
    design, but no hex). `CLAUDE.md` files are not scanned.
- **Rules**, JavaScript regexes applied per line, all `g`. Any match is a failure:

  | Rule id | Regex | Catches |
  |---|---|---|
  | `palette` | `\b(bg\|text\|border\|ring\|ring-offset\|from\|via\|to\|divide\|placeholder\|outline\|fill\|stroke\|accent\|decoration\|shadow\|caret)-(slate\|gray\|zinc\|neutral\|stone\|red\|orange\|amber\|yellow\|lime\|green\|emerald\|teal\|cyan\|sky\|blue\|indigo\|violet\|purple\|fuchsia\|pink\|rose\|white\|black)\b` | raw palette utilities, including variant-prefixed ones (`hover:bg-slate-700`) |
  | `hex` | `#[0-9a-fA-F]{3,8}\b` | hex literals |
  | `colour-fn` | `\b(rgba?\|hsla?)\(` | `rgb()`/`hsl()` literals and arbitrary values such as `shadow-[…rgb(…)]` |
  | `dark-variant` | `(^\|[\s"'\x60{:])dark:` | `dark:` variants |
  | `focus-ring` | `\bfocus(-visible)?:(ring\|outline-none)\b\|\bring-offset-` | leftover per-element focus rings (the global rule owns focus) |

  (`\|` above is a table escape. In the script it is a plain `|`. `\x60` is a backtick.)
- **Output:** one line per hit, `path:line: [rule] matched-text`, then a summary. Exit 1 if there
  are any hits. Otherwise print `check:ui OK (<n> files)` and exit 0.
- **Confirmed** baseline: today the only `hex`/`colour-fn` hits are the `body` rules in the three
  `src/index.css` files, which §3 removes. There are no `dark:` usages. The `palette` rule will hit
  roughly 980 lines until §6–§8 are done.

**`scripts/check_contrast.mjs`** (Node ≥ 18, built-ins only):
- Parses `frontend/shared/theme/tokens.css`. It reads only declarations whose value is exactly three
  integers 0–255 (an RGB triplet) and skips everything else (`--shadow-*`, `color-scheme`, the
  `@layer base` rules).
- **Builds four complete token sets by layering scopes the way the cascade does:**
  - `light` = the `:root, [data-theme="light"]` block;
  - `dark` = `light` overlaid with the `[data-theme="dark"]` block;
  - `stage-light` = `light` overlaid with the `[data-surface="stage"]` block;
  - `stage-dark` = `dark` overlaid with the `[data-surface="stage"]` block, then the
    `[data-theme="dark"] [data-surface="stage"]` block.

  So a token the stage forgets to override is still checked, using the inherited paper value. That
  is exactly the case C1 found.
- Computes WCAG 2.1 ratios for this pair list, in every set (45 pairs per set, 180 total):
  - **text, ≥4.5:1:**
    - `fg`, `fg-secondary`, `fg-muted`, `link`, each against `canvas`, `surface`,
      `surface-sunken`, `primary-subtle` (16);
    - `success-fg`, `danger-fg`, `warning-fg`, each against `canvas`, `surface`,
      `surface-sunken` and its own `*-subtle` (12);
    - `on-primary`/`primary`, `on-primary`/`primary-hover` (2);
    - `on-success`/`success-solid`, `on-danger`/`danger-solid`, `on-warning`/`warning-solid` (3);
    - `on-tile-N`/`tile-N` for N = 1…8 (8).
  - **non-text, ≥3:1:** `border-strong` against `surface` and `canvas`; `focus` against `canvas`
    and `surface` (4).
- Prints a Markdown table (set, pair, foreground hex, background hex, ratio to 2 decimals,
  threshold, PASS/FAIL), then exits non-zero on any failure.
- The expected result for the §4 values is in §4 (180 pairs, 0 failures). Commit the output as
  `docs/ui/contrast-report.md`.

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
2. Shared theme folder (§2), app wiring (§3) and the `tailwind-merge` config (§3a), plus both
   guard scripts (§9), so they are available from here on. Apps now look broken.
   Run `npm run check:contrast` now: it must already report 0 failures, because it only reads
   `tokens.css`.
3. Primitives per app (§5).
4. Migrate Admin (§6), then Host paper, then Host stage (§7), then Player (§8). After each app:
   `npm run build` and `node scripts/check_ui_tokens.mjs <app>`.
5. Guards fully green, contrast report committed (§9).
6. Manual verification (below), then after-screenshots.
7. Context-hierarchy sync (per `.claude/rules/context-sync.md`; edit stale lines only):
   - `frontend/CLAUDE.md`: "share nothing" is no longer true (`shared/theme/`); the config table
     changes (preset, `fs.allow`, Inter); the emitted-config note.
   - each `src/CLAUDE.md`: `index.css`; theme bootstrap; Player viewport.
   - each `components/CLAUDE.md`: new primitives, renamed Button variants, Button `xl` and Badge
     `size`, ThemeToggle.
   - each `lib/CLAUDE.md`: `cn` now uses `extendTailwindMerge` with the custom font sizes and
     shadows.
   - each `pages/CLAUDE.md` where layout/stage notes change.

## Verification

- [ ] `npm run build` green for all three apps. None of these exist:
      `frontend/<app>/{tailwind,vite}.config.{js,d.ts}`, `frontend/<app>/tsconfig.node.tsbuildinfo`,
      `frontend/shared/theme/*.{js,d.ts}`.
- [ ] `npm run check:ui` and `npm run check:contrast` exit 0 when run from the stock macOS shell (and
      from Linux/CI). The contrast report shows 180 pairs, 0 failures, and is committed as
      `docs/ui/contrast-report.md`.
- [ ] `diff` host vs admin for `button`, `card`, `input`, `select`, `textarea`, `badge`,
      `ThemeToggle` (and `segmented` if a component) and `src/lib/utils.ts` is empty.
- [ ] `cn` merge check: the rendered Player Submit button's `class` contains both `text-on-primary`
      and `text-heading-3`, and its label is visible on the white stage pill.
- [ ] Preset defaults: an element with a bare `border` class shows the hairline `border` colour (not
      an fg-coloured line), and input placeholders render in `fg-muted` in both themes.
- [ ] Fresh profile / cleared storage, OS set to dark → each app opens dark; OS light → light. No
      flash of the other theme on hard reload.
- [ ] With nothing stored, flipping the OS theme live switches an open app.
- [ ] Click the toggle → theme flips, `localStorage['buzzer-theme']` is set, reload keeps it, and
      flipping the OS no longer changes it.
- [ ] Under nginx (`:8080`), a second tab of another app follows a toggle (`storage` event).
- [ ] Keyboard only, in both themes: Tab through every route of every app; every interactive element
      shows the focus outline (blue on paper, gold on stage); no mouse-click focus rings.
- [ ] ThemeToggle in the browser accessibility tree (DevTools → Accessibility): name "Dark theme",
      role button, pressed state flips on each click; the name never changes.
- [ ] Host toggle placement: exactly one toggle on every paper route, overlapping nothing at 1280×800
      and 1920×1080. On `/game/:code/*` it appears only inside the bottom-right panel. On the
      `GameLayout` error screen (open `/game/ZZZZZZ/lobby` for a room that doesn't exist) it is at the
      top right, and the screen uses stage colours.
- [ ] Player `GameLayout` error screen uses stage colours, and the toggle is visible.
- [ ] Host stage typography: in DevTools, no element on a stage route has a computed `font-size`
      below 20px except the corner panel's "Room Code" label.
- [ ] Stage status surfaces readable in both themes: Player click_region image-load error box (point
      the question at a broken image), Host question "Locked" badge, Player result "Incorrect" /
      "Close!" text.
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
- **Focus double-up.** Any `focus:ring-*` left behind draws on top of the global outline. The
  `focus-ring` rule in `check_ui_tokens.mjs` now enforces its removal.
- **Dark paper vs dark stage** (`#191919` vs `#141a45`) differ only by hue: their luminance contrast is
  1.06:1 (computed). If they read alike on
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
- **Overscroll shows paper around the stage.** `<html>`/`<body>` keep the paper `canvas`, so iOS
  rubber-band scrolling or a page shorter than its content can briefly show a paper-coloured edge
  around a `min-h-screen` stage root. Accepted: it is cosmetic, and fixing it needs `:has()` on
  `<html>` or JS that toggles a class on `<html>` per route.
- **`tailwind-merge` list drift.** The `font-size` list in `src/lib/utils.ts` (§3a) must match the
  preset's custom `fontSize` keys. Adding a size to the preset without adding it there brings back
  the colour-dropping bug. The cross-reference comments in both files are the mitigation.
- **Larger Host stage controls.** Making every stage button `xl` and every stage text ≥20px makes
  the GameOver per-question breakdown taller (more scrolling on the projector). Accepted: readability
  from the back of the room is the T9 requirement.

## Revision log (Goldfish test 1)

Goldfish test 1 (fresh session, 2026-10-03) found these gaps. Each row says where the fix lives.
Scope is unchanged. The only additions are mechanisms the existing scope needed in order to work:
the `tailwind-merge` config, the stage wrapper element, and the Badge/Button size variants.

| Finding | Problem | Resolution (section) |
|---|---|---|
| C1 | Stage didn't override `*-subtle`, `primary-subtle`, `fg-disabled`, so stage danger/warning blocks inherited paper fills (1.78–2.32:1). The contrast script's set composition was unspecified, so it could miss this. | Stage table now defines all of them for both themes, and §2 lists which tokens may inherit (§2, §4). `check_contrast.mjs` builds each set by cascade layering, and its pair list adds `primary-subtle` pairs (§9). |
| C2 | Stage-light `danger-fg` 4.32 on canvas / 3.55 on surface, `success-fg` 4.15 on surface. The rule "darken surface" couldn't fix a canvas failure. | New stage `success/danger/warning-fg` `#6fdc8c` / `#ffa198` / `#ffb766`, with every ratio recorded. The fix rule now targets stage text or subtle tokens, never paper values (§4). Also found while recomputing: light `success-fg` was 4.38 on `surface-sunken`, now `#187534` (§4). |
| C3 | `tailwind-merge` treats custom `text-*` sizes as colours and deletes `text-on-primary` and similar classes. | New §3a: exact `extendTailwindMerge` config, list-sync rule and browser acceptance check. Verification and risks updated. |
| C4 | Including `../shared/theme/tailwind-preset.ts` in a `composite` project fails with TS6059; `noEmit` is disallowed (TS6310); a bad `outDir` would re-create JS that shadows `.ts`. | Exact `tsconfig.node.json` (`rootDir: ".."`, `outDir`/`tsBuildInfoFile` under the app's `node_modules/.tmp`); `tsconfig.json` includes only `theme.ts`; preset is import-free and cast at the use site (§1, §2, §3). |
| C5 | Guard: bash `**` doesn't recurse on macOS bash 3.2; the spec's own `rgb(var(--primary))` shadow would fail it; canvas colours unaccounted for. | Guard rewritten as `check_ui_tokens.mjs` with exact file walk, rules, output and baseline (§9). Nav indicator is a `before:` pseudo-element (§6). Canvas audit **Confirmed** no canvas-drawn colours, plus a rule for any future case (§5). |
| C6 | "No text <20px on stage" contradicted Badge (12px), default Button sizes, `text-lg` room code, unspecified TimerBar label. | Single explicit exception plus a size table; new Button `xl` and Badge `size="lg"`; TimerBar label sizes (§5, §7). |
| C7 | Host toggle: how `App` hides it on `/game/*` was unspecified; fixed top-right could overlap paper-page header actions. | `PaperThemeToggle` with `useMatch` inside `BrowserRouter`; stage panel placement; error-branch placement; `pt-16` on Host paper pages (§7). |
| C8 | `GameLayout` early returns could render outside the stage; Host's normal branch has no DOM wrapper at all. | Exact wrapper requirement for every render branch in Host and Player, with **Confirmed** current line refs (§7, §8). |
| C9 | Replacing `theme.colors` breaks default border colour (→ `currentColor`), ring colour (→ `#3b82f6`) and placeholder colour (→ `#9ca3af`). | `borderColor.DEFAULT`, `ringColor.DEFAULT` in the preset; placeholder rule in `tokens.css` with matching specificity (§2). |
| C10 | ThemeToggle combined a changing `aria-label` with `aria-pressed`. | Fixed name "Dark theme" + `aria-pressed`, icon `aria-hidden` (§5); accessibility-tree check (Verification). |
| Minor | Missing contrast pairs; shadow tokens break naive parsing; HomePage nav pills using `aria-pressed`; QR instance ambiguity; lockfiles; `theme.ts` import path; dimmed-tile "Verify" left open. | Pair list + triplet-only parsing (§9); Segmented link variant uses `aria-current` (§5, §7); both QR wrappers named (§7); lockfile row (§3); import path (§2); dimmed tiles computed and accepted as exempt (§4, §8). |
