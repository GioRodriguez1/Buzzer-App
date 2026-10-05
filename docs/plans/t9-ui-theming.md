# T9 — UI Look-and-Feel & Theming

> Spec produced by the Elephant design-discussion process (2026-10-03). Labels used below:
> **Confirmed** = verified against source during design; **Decided** = a call this document makes
> and explains; **Verify** = something the implementer must check in the code before acting, because
> design did not read that exact spot.
>
> **Status:** Goldfish test 1 run 2026-10-03; its findings (C1–C10 plus minors) are folded in; see
> [Revision log](#revision-log-goldfish-test-1). Goldfish test 2 run 2026-10-04; it independently
> recomputed all 180 contrast pairs (0 failures, every quoted minimum matched) and found G1–G8, now
> folded in; see [Revision log (Goldfish test 2)](#revision-log-goldfish-test-2). Goldfish test 3
> run 2026-10-04; it found H1–H6 plus five minor gaps, now folded in; see
> [Revision log (Goldfish test 3)](#revision-log-goldfish-test-3). All contrast
> ratios in this document were recomputed with the WCAG 2.1 relative-luminance formula.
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
**Revised after manual testing (R1–R9, below):** the night band is gone (R5). Host, Player and
Admin share one neutral paper theme (light and dark) on every route, and the answer choices are
the one place with strong game colours (R6).

## Technical Plan

1. **One shared, framework-free theme folder**, `frontend/shared/theme/`. It holds the CSS
   custom-property tokens (the only place colour literals may exist), a Tailwind preset that
   *replaces* Tailwind's colour palette with those tokens, and a tiny DOM-only `theme.ts` for
   reading, setting and subscribing to the theme. All three apps consume it.
2. **Theme is an attribute on `<html>`**: `data-theme="light|dark"`. An inline script in each
   `index.html` sets it before first paint. **Decided:** the toggle is two-state Light/Dark with no
   "System" option in the UI. First visit follows `prefers-color-scheme`. Nothing is stored until
   the user clicks the toggle; after that the stored choice wins.
3. **One surface everywhere (R5).** Every route in all three apps, including Host and Player
   gameplay, uses the paper tokens of the current theme. *(Originally gameplay was a "stage": a
   `data-surface="stage"` element re-pointed the tokens to a deep-indigo palette. R4 removed it
   from Player and R5 from Host; the stage token blocks were deleted from `tokens.css`.)*
4. **Answer tiles are the colour (R6).** Answer choices use the `tile-*` tokens with a fixed
   letter → colour mapping shared by Host and Player: A blue (`tile-2`), B green (`tile-4`),
   C orange (`tile-6`), D red (`tile-1`), then E purple (`tile-5`), F pink (`tile-7`), G teal
   (`tile-8`), H gold (`tile-3`), repeating after H. Each tile shows its letter (A, B, C, …;
   no shape glyphs since R7), so colour is never the only cue. *(R4 briefly made tiles neutral.)*
5. **React components stay per app**, matching the repo's existing convention. Admin's and Host's
   shared primitives stay byte-identical. Each app gets a `ThemeToggle` plus retokened and new
   primitives. Button styling is exposed as a class helper, `buttonClasses({ variant, size })`, so
   links that look like buttons stay `<a>` elements (§5).
6. **Two guard scripts, both dependency-free Node (`.mjs`)** so they run identically on macOS
   (bash 3.2, BSD/ugrep `grep`), Linux and CI: one rejects raw palette utilities, colour literals,
   `dark:` variants and leftover focus rings; one computes WCAG contrast for every declared token
   pair in both token sets (light, dark; four sets until R5 removed the stage). Together with `npm run build`, these are the safety net (there are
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
| Gameplay on plain paper with only loud tiles | Most cohesive but least "game show". Rejected by the user at design time. *(Adopted after manual testing: R4 moved Player to paper, R5 moved Host to paper, and R6 made the tiles the colourful element, so this is now the design.)* |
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

> **R5 reading note (applies to every section below).** The stage was removed after manual
> testing. Wherever §2, §4, §7, §8 or §9 describe `data-surface="stage"`, the two stage scopes in
> `tokens.css`, the stage token table, "on stage" colours (white `primary` pill, gold focus,
> indigo canvas) or the `stage-light` / `stage-dark` contrast sets, that text is **historical**.
> Current state: `tokens.css` has two scopes (light, dark); `check_contrast.mjs` builds two sets,
> 90 pairs; neither `GameLayout` sets `data-surface`. What still applies on Host `/game/*`
> routes, now on paper: the readability sizing (text ≥20px except the corner "Room Code" label,
> `Button size="xl"`, `Badge size="lg"`), the results-bar, heatmap-ring and legend rules, the
> corner panel and the toggle placement.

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
  - Plus `stage-question`: `clamp(1.75rem, min(3vw, 5.5vh), 3.5rem)` / 1.1 / −1px / 700, for Host on a projector (R13; was `clamp(2.5rem, 3.6vw, 4.5rem)`). The `5.5vh` term shrinks it on short screens; 1.75rem = 28px keeps the ≥20px stage rule. Used only by Host `game/QuestionPage.tsx`.
  - Tailwind's default sizes (`text-sm` … `text-8xl`) remain available.
- `theme.borderRadius` is **replaced** with the Notion scale: `none` 0, `DEFAULT` 4px, `xs` 4px,
  `sm` 5px, `md` 8px, `lg` 12px, `xl` 16px, `2xl` 20px (game tiles only), `full` 9999px.
  - Note: this changes what existing `rounded-lg` / `rounded-xl` mean. Every file is being
    restyled anyway; pick radii from the rules in §5–§8, not from the old classes.
  - Compared with Tailwind 3.4's default scale, the only key that disappears is `3xl`. Any
    `rounded-3xl` (or a side/corner form such as `rounded-t-3xl`) would silently generate no CSS,
    so the `radius-removed` guard rule (§9) rejects it.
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

There are two ideas here, and they must not be confused: the **resolved** theme (what storage or
the OS says) and the **applied** theme (what `<html data-theme>` currently is). The toggle always
flips the *applied* theme. If it read the resolved theme instead, it would get stuck when storage
is blocked: the write fails, the resolved theme stays the OS value, and every click would set the
same theme again.

- `resolveTheme()` (module-private): stored value if valid, else
  `matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'`. Same logic as the
  inline bootstrap.
- `getTheme(): 'light' | 'dark'` (exported): the **applied** theme,
  `document.documentElement.dataset.theme` if it is `'light'` or `'dark'`, else `resolveTheme()`
  (in case the bootstrap did not run). Returns a string primitive, so it is safe as a
  `useSyncExternalStore` snapshot.
- `applyTheme(t)` (module-private): if `t` differs from the current `dataset.theme`, sets it and
  calls every subscriber with `t`. **Every path that changes the theme goes through `applyTheme`,
  so subscribers are always notified**: the toggle, the OS listener and the cross-tab listener.
- `setTheme(t)`: sets the module-private flag `chosenThisPage = true`, writes storage (try/catch),
  then `applyTheme(t)`. **Only this function writes storage, and only the toggle calls it.**
- `toggleTheme()`: `setTheme(getTheme() === 'dark' ? 'light' : 'dark')`, flipping the applied theme.
- `subscribe(fn): () => void`: adds `fn`, returns its unsubscribe.
- **On module initialization, first:** if `document.documentElement.dataset.theme` is not
  `'light'` or `'dark'` (missing or invalid, i.e. the bootstrap did not run or was edited), call
  `applyTheme(resolveTheme())`. This does not write storage and does not set `chosenThisPage`. It
  guarantees that `getTheme()`, the toggle icon and `aria-pressed` always describe what is actually
  painted. (Without it, a dark-OS user with no bootstrap would see the light `:root` values while
  the toggle showed `Sun`, and the first click would "switch" to light, which changes nothing.)
- On module load, it then registers two listeners:
  - `matchMedia` change: `if (!hasStoredTheme() && !chosenThisPage) applyTheme(resolveTheme())`.
    The `chosenThisPage` check keeps a manual choice in force for the rest of the page's life
    even when storage is blocked and the write failed.
  - `storage` event: if `e.key === 'buzzer-theme'` or `e.key === null` (storage cleared), then
    `applyTheme(resolveTheme())`, so other open tabs of the same origin follow.
- Every `localStorage` access is wrapped in try/catch (private mode or blocked storage). On failure
  a read behaves as "nothing stored" and a write is skipped. It never throws. With storage blocked,
  a manual choice therefore lasts until reload, and after reload the OS preference applies again
  (accepted; see Known open risks).
- **ThemeToggle reads it with** `useSyncExternalStore(subscribe, getTheme)` (React 18, no extra
  dependency), so its icon and `aria-pressed` follow OS and cross-tab changes as well as clicks.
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
| `tile-1`…`tile-8` | red `#c4302b`, blue `#0062c4`, gold `#f2c230`, green `#18803a`, purple `#7a3fc2`, orange `#b54a00`, pink `#c0287f`, teal `#1d7d79` | same | answer tiles (Host and Player, R6). Mapping A→`tile-2` blue, B→`tile-4` green, C→`tile-6` orange, D→`tile-1` red, E→`tile-5`, F→`tile-7`, G→`tile-8`, H→`tile-3` gold |
| `on-tile-1`…`on-tile-8` | `#ffffff`, except `on-tile-3` (gold) = `#191918` | same | all ≥4.9:1 |
| `tile-edge` | `255 255 255` used at /30 | same | 2px top edge on tiles |
| `qr-plate` | `#ffffff` | `#ffffff` | white plate behind the QR code in both themes (scannability) |

**Stage overrides — removed in R5** (historical; these blocks no longer exist in `tokens.css`) (`[data-surface="stage"]` and `[data-theme="dark"] [data-surface="stage"]`).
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

**Expected `check_contrast.mjs` result since R5:** 90 pairs (45 per set × 2 sets: light, dark), 0
failures; the lowest text pair is `on-primary`/`primary` 4.57. *(Before R5:* 180 pairs (45 per set × 4 sets), 0
failures. The lowest text pair is `on-primary`/`primary` 4.57 (both paper themes); stage-light
lowest is 4.71 (`fg-muted`/`primary-subtle`), stage-dark lowest 4.93 (`on-tile-8`/`tile-8`). The
lowest non-text pair is light `border-strong`/`canvas` 3.14.*)*

**Disabled tiles** (`saturate-50 brightness-75`, computed with the CSS filter matrices): label/tile
ratios become tile-1 5.62, tile-2 5.46, tile-3 6.02, tile-4 4.56, tile-5 5.51, tile-6 5.02,
tile-7 5.63, tile-8 4.41. Disabled controls are exempt under WCAG 1.4.3, so this is **Decided:
accepted as exempt**, not added to the script. It is recorded here so the §8 "Verify" needs no
further action.

### 5. Primitives (`src/components/ui/`, per app)

**Host and Admin: byte-identical copies** of `button.tsx`, `card.tsx`, `input.tsx`, plus new
`select.tsx`, `textarea.tsx`, `badge.tsx`, `segmented.ts` and `ThemeToggle.tsx`, all in
`src/components/ui/`. New files follow the existing lowercase convention, except `ThemeToggle.tsx`,
whose name the §2 import path fixes. Host keeps its own `TimerBar`. After editing, `diff` host vs
admin for these files must be empty.

- **Button and `buttonClasses` (Decided).** `button.tsx` exports two things:
  - `buttonClasses(opts?: { variant?: ButtonVariant; size?: ButtonSize }): string`, defaults
    `variant: 'primary'`, `size: 'md'`. It returns `cn(BASE, VARIANTS[variant], SIZES[size])`, where
    `BASE`, `VARIANTS` and `SIZES` are module-level constant objects whose values are complete,
    literal class strings (H1 rule: never assemble a class name from pieces).
  - `Button`, which renders `<button className={cn(buttonClasses({ variant, size }), className)} {...rest}>`.
    `Button` has no styling of its own outside `buttonClasses`, so the two can never drift.
  - `ButtonVariant` and `ButtonSize` are exported type aliases.
  - Host and Admin `button.tsx` are byte-identical, including `buttonClasses`. Player has its own
    copy with the same exports and Player values (below).
  - `BASE` = `inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:bg-surface-sunken disabled:text-fg-disabled disabled:pointer-events-none aria-disabled:bg-surface-sunken aria-disabled:text-fg-disabled aria-disabled:pointer-events-none`.
    The `aria-disabled:` copies exist because an `<a>` cannot be `:disabled` (Tailwind 3.4 has the
    `aria-disabled:` variant built in). Disabled styling uses colour, not opacity.
  - Variants:
    - `primary`: `bg-primary text-on-primary hover:bg-primary-hover`
    - `secondary`: `bg-surface text-fg border border-border-strong hover:bg-surface-sunken`
    - `ghost`: `text-fg-secondary hover:bg-surface-sunken hover:text-fg`
    - `destructive`: `bg-danger-solid text-on-danger hover:opacity-90`
  - Rename the current `default` variant to `primary` and `outline` to `secondary`, and update the
    call sites **in the same step** (§10 step 3).
  - Radius `rounded-md` (in `BASE`).
  - Sizes: sm `h-8 px-3 text-sm`, md `h-10 px-4`, lg `h-12 px-6 text-lg`, **xl `h-14 px-8 text-xl`**
    (new; used on Host stage routes only, where every button must be `xl`, see §7. It exists in
    Admin too only because the files are byte-identical).
  - **Remove** every `focus:outline-none`, `focus:ring-*` and `ring-offset-*`; the global rule
    handles focus.
- **Links that get button styling (Confirmed: these are the only `<a>` elements in the three
  apps' `src/`).** Each stays an `<a>` with its existing `href` and handlers, and takes its classes
  from `buttonClasses()`:
  - Host `LoginPage.tsx:81`, "Sign in with UW NetID": `className={cn(buttonClasses({ variant: 'primary', size: 'lg' }), 'w-full')}`.
    Today's `loading` branch (`bg-slate-700 … pointer-events-none`) becomes `aria-disabled="true"`
    plus `tabIndex={-1}` while `loading` (both omitted otherwise), so the `aria-disabled:` classes
    in `BASE` grey it out and it leaves the tab order.
  - Player `NamePage.tsx:151`, "Sign in with UW NetID" (keeps its `onClick` that saves
    `joinRoomCode`): `className={cn(buttonClasses({ variant: 'primary', size: 'lg' }), 'w-full')}`.
  - Host HomePage nav `Link`s (Play, Manage Games) are **not** button-styled; they use the
    Segmented helpers (below).
  - Admin has no `<a>` elements. `NavLink`s in Admin `App.tsx` use the sidebar classes in §6.
  - Any future link that must look like a button follows the same rule. Never wrap a navigation in
    `<button onClick={() => location.href = …}>`.
- **Card.**
  - `rounded-lg border border-border bg-surface`, no shadow by default (Notion level 0).
  - Prop `elevated` adds `shadow-1`. Destructure it so it is never spread onto the `<div>`.
  - `CardHeader` `px-6 pt-6 pb-2`; `CardContent` `px-6 pb-6`.
  - **New export `CardTitle`** in `card.tsx`: an `<h2>` with `text-heading-3 text-fg`, accepting
    `className` and native heading props (same pattern as the other Card parts). Today the context
    docs list only `Card`, `CardHeader`, `CardContent`, so any heading a caller currently writes
    inside `CardHeader` becomes `<CardTitle>`. A caller that needs a different heading level keeps
    its own element and adds `text-heading-3 text-fg`.
- **Input / Select / Textarea.**
  - `rounded-sm border border-border-strong bg-surface text-fg placeholder:text-fg-muted px-3 h-10`.
  - Textarea uses `py-2` and no fixed height.
  - Select gets the same classes on a native `<select>`.
  - File inputs (wherever used) add
    `file:mr-3 file:rounded-sm file:border file:border-border-strong file:bg-surface-sunken file:text-fg file:px-3 file:h-8`.
- **Badge** (`badge.tsx`, Host and Admin only).
  - Renders a `<span>`. Props: `tone?: 'neutral' | 'primary' | 'success' | 'danger' | 'warning'`
    (**default `'neutral'`**), `size?: 'sm' | 'lg'` (**default `'sm'`**), `className`, and native
    span props. Exports `Badge` and the `BadgeTone` type.
  - `rounded-full`. Sizes: `sm` `px-2 py-0.5 text-eyebrow`; `lg` `px-3 py-1 text-xl font-semibold`
    (Host stage routes only, §7).
  - Tones (a constant object of literal class strings, per the H1 rule): `neutral`
    (`bg-surface-sunken text-fg-secondary`), `primary` (`bg-primary-subtle text-link`), `success`
    (`bg-success-subtle text-success-fg`), `danger` (`bg-danger-subtle text-danger-fg`), `warning`
    (`bg-warning-subtle text-warning-fg`). Every tone passes on stage too, because the stage now
    defines its own `*-subtle` and `primary-subtle` (§4).
  - **Session-status → tone, used by both Admin `SessionsPage` and Host `HomePage`** ("My
    Sessions"): `LOBBY` → `neutral`, `IN_PROGRESS` → `success`, `COMPLETED` → `primary`,
    `ABANDONED` → `danger`. (Host filters `ABANDONED` out client-side, so it never renders there,
    but the map stays total so the two copies read the same.) Each page keeps its own copy of the
    map, typed `Record<SessionStatus, BadgeTone>` (declare
    `type SessionStatus = 'LOBBY' | 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED'` locally if the page
    has no such type yet).
- **Segmented** (two-or-more-option toggle used by the T8 Text/Image switch, the Sessions
  tabs/format buttons, the UserDetailPage toggles, the Player NamePage mode toggle and the Host
  HomePage nav pills).
  - **Decided: class helpers, not a component**, because the same look has to work on `<button>`
    and on `NavLink`/`Link`, and a component would need to wrap both. File
    `src/components/ui/segmented.ts` (plain `.ts`, no JSX) exports exactly:
    - `segmentedTrack: string` = `inline-flex items-center gap-1 bg-surface-sunken rounded-md p-1`
    - `segmentedOption(active: boolean): string` = `cn('inline-flex items-center justify-center h-8 px-3 rounded-sm text-sm font-medium', active ? 'bg-surface text-fg shadow-1' : 'text-fg-muted hover:text-fg')`
  - Usage: the track element gets `className={segmentedTrack}`; each option gets
    `className={segmentedOption(isActive)}`. With `NavLink`, pass
    `className={({ isActive }) => segmentedOption(isActive)}`.
  - Callers add any width or layout classes, e.g. `cn(segmentedTrack, 'w-full')`.
  - **ARIA is the caller's job, and it depends on what the option is:**
    - a `<button type="button">` that switches state (Text/Image, Sessions filter and format,
      HOST/PLAYER, NamePage mode): `aria-pressed="true"` on the active option and `"false"` on the
      others;
    - a navigation link (Host HomePage pills): **no** `aria-pressed`. The active link gets
      `aria-current="page"`, which `NavLink` sets automatically. If a plain `Link` is used, set it by
      hand. **Confirmed** current markup (`HomePage.tsx:96–117`): Play and Manage Games are plain
      `Link`s; on `/home`, Play is always the active one, so it gets `aria-current="page"` by hand
      and `segmentedOption(true)`, Manage Games gets `segmentedOption(false)`. Roster is a
      `<button>` that calls `navigate(...)` and is `disabled` until a course is chosen. It keeps
      being a `<button>` (it is disabled-capable and never the current page), takes
      `segmentedOption(false)` plus `disabled:text-fg-disabled disabled:pointer-events-none`
      (replacing `disabled:opacity-50`), and gets neither `aria-pressed` nor `aria-current`.
  - Host and Admin `segmented.ts` are byte-identical. Player has its own copy (below).
- **ThemeToggle.**
  - A `<button type="button">` that calls `toggleTheme()` on click and reads its state with
    `const isDark = useSyncExternalStore(subscribe, getTheme) === 'dark'` (§2).
  - It renders only the button. Placement (`fixed …` wrapper) is the caller's job, per §6–§8.
  - **ARIA (Decided):** a fixed accessible name plus a pressed state, never a name that changes:
    `aria-label="Dark theme"` and `aria-pressed={isDark}`. A screen reader then says "Dark theme,
    toggle button, pressed / not pressed". (A changing label combined with `aria-pressed` would say
    "Switch to light theme, pressed", which contradicts itself.) No `title` attribute.
  - Visible icon (`aria-hidden="true"`, lucide `size={20}`): `Moon` while light, `Sun` while dark.
  - **Composition (Decided):** a raw `<button>`, not `<Button>`, styled only through the helper:
    - Host/Admin: `className={cn(buttonClasses({ variant: 'ghost', size: 'md' }), 'h-10 w-10 p-0')}`.
      `md` already gives `h-10` and `BASE` gives `rounded-md`; `w-10` makes it square, and `p-0`
      removes `md`'s `px-4` (tailwind-merge drops `px-4` because a later `p-*` overrides it), so the
      20px icon is centred by `BASE`'s `inline-flex items-center justify-center`.
    - Player: `className={cn(buttonClasses({ variant: 'ghost', size: 'md' }), 'w-12 p-0')}`.
      Player `md` already gives `h-12` and Player `BASE` gives `rounded-full`; `w-12` makes it a
      48px circle, and `p-0` removes `md`'s `px-5`.
    - No other classes. The ghost variant's `text-fg-secondary` and `hover:bg-surface-sunken` pick up
      stage values automatically when the toggle sits inside the stage wrapper.
  - Host/Admin `ThemeToggle.tsx` imports `buttonClasses` from `./button` and `cn` from
    `../../lib/utils`, and is byte-identical between the two apps.

**Player** (its own restyled copies of `button.tsx`, `card.tsx`, `input.tsx`, `TimerBar.tsx`, plus
new `segmented.ts` and `ThemeToggle.tsx`; Player has no `select`, `textarea` or `badge`):
- Button:
  - Same structure as Host/Admin: exports `buttonClasses`, `Button`, `ButtonVariant`, `ButtonSize`,
    with `Button` consuming `buttonClasses()`. Player `BASE` is the Host/Admin `BASE` with
    `rounded-full` instead of `rounded-md`, plus `motion-safe:active:scale-95 transition-transform`
    (below).
  - Same four variants and the same `default`→`primary` / `outline`→`secondary` rename, but radius
    `rounded-full` (pill).
  - Sizes: md `h-12 px-5 text-base` (default), lg `h-14 px-6 text-lg`. **`sm` is removed from the
    `size` type** (every tap target is ≥48px). Any existing `size="sm"` call site becomes `md`.
    Because the union no longer contains `sm`, `tsc -b` flags every one, so `npm run build` finds
    them.
  - Press feedback: keep the existing `active:scale-95`, written as
    `motion-safe:active:scale-95 transition-transform`, so it respects reduced motion.
- Input: `rounded-md h-14 text-xl`.
- Card: `rounded-xl`, with the same `elevated` prop and `CardTitle` export as Host/Admin.
- Segmented (`segmented.ts`): same two exports and ARIA rules as Host/Admin, with Player values:
  - `segmentedTrack` = `flex w-full gap-1 bg-surface-sunken rounded-full p-1`
  - `segmentedOption(active)` = `cn('flex-1 inline-flex items-center justify-center h-12 px-4 rounded-full text-base font-semibold', active ? 'bg-surface text-fg shadow-1' : 'text-fg-muted hover:text-fg')`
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

**Static class names (rule, all apps).** Tailwind only generates a class it finds written out in
full in a scanned file. A class built at runtime, such as `` `bg-tile-${n}` `` or
`'text-' + tone + '-fg'`, generates no CSS, and neither `npm run build` nor `check:ui` notices: the
element just renders transparent or in the inherited colour. Therefore:
- **Never construct a Tailwind class name from pieces.** Select among complete literal strings
  instead: a constant array (indexed), a constant object (keyed), or a ternary between two literals.
- This applies to tiles (§8), Badge tones (§5), heatmap tiers (§7), Button variants/sizes (§5), the
  TimerBar fill (§5) and any status-to-colour map.
- Verification includes a grep for template literals and concatenations that contain a token
  prefix (see Verification).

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
- **HomePage layout: reverted (R10).** R2's two-column/sticky layout was tried and rejected
  after manual testing. `HomePage.tsx` is back to the single-column T9 version described above
  (nav row, "My Sessions" card when there are sessions, "Create Game Room" card with Sign Out in
  its header), the structure committed in `622c912`.
- **Host Home and Roster centring (R16).** Both pages centre one content container in the
  viewport; text inside cards and forms keeps its natural (left) alignment.
  - `HomePage`: the root keeps `min-h-screen flex flex-col items-center justify-center p-4 pt-16`;
    its children (nav row and both cards) sit in one wrapper `w-full max-w-2xl flex flex-col
    gap-4` (672px; was each child `w-full max-w-lg`, 512px), so the nav and cards share one centred
    column with aligned edges. Below 672px it is full width minus `p-4`, as before.
  - `RosterPage`: the root `p-6 pt-16 max-w-5xl` gains `mx-auto w-full`, so the 1024px column is
    centred instead of anchored to the left edge. Below 1024px nothing changes.
  - `GamesPage` (Host "Manage Games"): same fix, root `p-6 pt-16 max-w-4xl` gains `mx-auto w-full`
    (896px column, centred). The R1 "Back to Home" link stays at the column's left edge. Admin's
    `GamesPage` is unchanged (it sits inside the Admin sidebar layout).
- **GamesPage "Back to Home" (R1).** Host `GamesPage` (not Admin's, which has a sidebar) gets a
  react-router `<Link to="/home">` above the header, styled
  `buttonClasses({ variant: 'ghost', size: 'sm' })` with an `ArrowLeft` icon and the text "Back to
  Home". It is a link, not a button, because it navigates (§5 rule for button-styled links). It is
  keyboard reachable and uses the global focus outline, with the same destination and wording as
  `RosterPage`'s existing "Back to Home".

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

**Game routes** (`/game/:code/*`; called "stage routes" below, historically). **R5:** both
`GameLayout` branches keep their single wrapper `<div className="min-h-screen">`, **without**
`data-surface`, so these routes use the same paper tokens as every other route. The sizing rules
below still apply.
- **Corner panel position (R8).** On the question phase the answer grid fills the bottom of the
  screen, so the panel moves to the top-right: `GameLayout` picks one of two literal class strings,
  `'fixed top-4 right-4'` when `phase === 'question'`, else `'fixed bottom-4 right-4'`. Contents
  are unchanged (QR, room code, `ThemeToggle`).
- **Corner panel is responsive (R14), breakpoint `lg` (1024px).** `lg` is the breakpoint the
  question screen already uses to reserve its `lg:px-44` (176px) side gutter for this panel, so
  the full card appears exactly where that gutter exists. Pure CSS; no viewport or fullscreen
  detection in JS, no logic change.
  - **`lg` and up (projector):** the full card as before: `flex-col`, `p-3`, QR on its
    `bg-qr-plate` plate, "Room Code" label, code `text-heading-3`, `ThemeToggle`. About 150px wide
    including the `right-4` inset, so it stays inside the 176px gutter and never overlaps the
    question or the Lock / Show Results controls.
  - **Below `lg`:** a compact one-row pill: `flex-row items-center gap-2 px-3 py-1.5`, the QR
    wrapper `hidden lg:block`, label "Room" (`text-eyebrow uppercase text-fg-muted`, the one
    allowed small label), code `text-xl font-mono font-black tracking-widest` (20px, the stage
    minimum), then the `ThemeToggle` (it lives in this panel and must stay reachable).
  - The panel's classes are complete literal strings with `lg:` variants; the position string
    from R8 is unchanged.
  - Because the question screen has no side gutter below `lg`, both its layouts get extra top
    padding below `lg` (`pt-20 lg:pt-6` for the answer-grid info region, `pt-20 lg:pt-8` for the
    single-column layout) so the pill never sits on the meta line.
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
    - **Track border, both states:** `border-2 border-border-strong`. Without it the off track
      (`surface-sunken` `#1a276b` / `#0f1436`) is about 1.2:1 against the stage canvas, so the
      control's outline disappears and only the knob shows. `border-strong` is 4.12 / 4.80 against
      the stage canvas (§4), which passes WCAG 1.4.11's 3:1. The knob's travel distance must be
      reduced by the 2px border on each side so it still sits inside the track.
- **Question page:**
  - **Layout (R8, R13, R18).** Every question type uses one full-viewport layout,
    `h-screen flex flex-col`: an **info region** on top and, for the types with
    `config.options` (`multiple_choice`, `true_false`, `multi_select`), an **answer region** below.
    Other types (`fill_in_the_blank`, `numeric_estimate`, `click_region`) have no answer region,
    so their info region takes the whole height (R18; they were a single centred column).
    - **Info region** (`flex-1 min-h-0 flex flex-col items-center gap-3 px-8 pt-20 pb-4 lg:px-44
      lg:pt-6`; `lg:px-44` is the corner-panel gutter, `pt-20` clears the compact pill below
      `lg`, R14). Rows, top to bottom, all `shrink-0` except the prompt area:
      1. meta line — wraps (R20): `flex flex-wrap items-center justify-center gap-x-3 gap-y-1
         text-center`, each label a `whitespace-nowrap` unit carrying its own leading `·`
         separator (`aria-hidden`), so a long line (e.g. fill-in "Up to 2 typos allowed") breaks
         between labels and stays inside the `lg:px-44` corner-card gutter; 2. `TimerBar`;
      3. **prompt area** `flex-1 min-h-0 w-full max-w-7xl flex flex-col items-center gap-3
         overflow-y-auto`: the prompt text (`shrink-0 text-center text-stage-question`, R13) and
         the **media**;
      4. the status block: the answered count (with "All answered!" / the "Answers locked" badge)
         **stacked above** the Lock / Show Results buttons at every viewport width
         (`flex flex-col items-center gap-3`; R19 reverted R18's side-by-side row).
    - **Media (R18).** For `click_region` the media is the question's tap image
      (`config.image`; the Host never showed it before R18, only the phones did; the target is not
      in the question payload, so showing it reveals nothing); otherwise the optional
      `promptImage`. It is an `<img>` with `flex-1 min-h-[20vh] w-full object-contain`, so it takes
      all the height left in the prompt area (the box grows, `object-contain` keeps the aspect
      ratio with no stretch or crop, and a smaller image scales up to fill it). No border (a
      border would frame the letterbox, not the picture). It never overlaps anything: it is a flex
      child of the prompt area, and the prompt area scrolls internally only in the extreme case of
      a prompt so long that the image would drop below `20vh`. Media and prompt text keep the
      existing hide-on-lock behaviour.
    - **Answer region** (`shrink-0`; `grid grid-cols-2 auto-rows-fr gap-4 px-6 pt-4 pb-6
      border-t border-border`, R13 hairline). Tiles are `div`s that stretch to fill their cells:
      `cn(ANSWER_TILE_BASE, answerTileColor(i))` plus `flex items-center gap-4 px-6 py-2 min-h-0
      overflow-hidden`. True/False tiles `TRUE_TILE` / `FALSE_TILE`, ✓ "True" / ✗ "False" at
      `text-display-1`.
    - **Answer text never clips (R20).** Sizes come from one constant table keyed by the number
      of grid rows (`ceil(options / 2)`, 1–2 rows use the first entry, more than 4 use the last),
      every class a complete literal string. Text size scales with the viewport *height* (the
      tile height is a fixed share of it), and the line count is chosen so that many lines
      always fit the tile at the 20px floor, so answers wrap instead of being cut mid-line:

      | Rows (options) | Region | Letter | Answer text | Image option cap |
      |---|---|---|---|---|
      | ≤2 (2–4) | `h-[33vh]` | `text-[clamp(2.5rem,5vh,3.375rem)]` | `text-[clamp(1.25rem,min(2vw,calc(4.6vh_-_0.8rem)),2.5rem)] leading-[1.15] line-clamp-3` | `max-h-[calc(16.5vh_-_3.25rem)]` |
      | 3 (5–6) | `h-[42vh]` | `text-heading-1` | `text-[clamp(1.25rem,min(1.7vw,calc(3.6vh_-_0.5rem)),2rem)] leading-[1.15] line-clamp-2` | `max-h-[calc(14vh_-_3rem)]` |
      | 4 (7–8) | `h-[50vh]` (was 42vh) | `text-heading-1` | `text-[clamp(1.25rem,min(1.5vw,calc(3vh_-_0.5rem)),1.75rem)] leading-[1.15] line-clamp-2` | `max-h-[calc(12.5vh_-_2.875rem)]` |

      The answer `<span>` also has `min-w-0` so long words wrap inside the tile. Computed
      (Inter ≈0.52 em per character): 4-option tiles hold ≈109–146 characters at 1920×1080,
      1280×800, 1280×720 and 1024×768 (longest sample answer: 102); 5–6-option tiles ≈74–103
      (longest sample: 71); 7–8 ≈74–130. The image cap equals the tile's inner height minus the
      plate padding, so image options fit too (they are not enlarged). `line-clamp` remains as a
      last-resort ellipsis only for answers longer than these capacities.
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
  - **Answer bars (`AnswerBarChart`): count placement (Decided).** **Confirmed** today
    (`ResultsPage.tsx:159–174`): the count sits *inside* the fill (`justify-end pr-3`), and the fill
    has a minimum width of 4% when the count is above 0. At 4% of the track, a two-digit `text-xl`
    count plus `pr-3` is wider than the fill, so it spills onto the track. On stage,
    `text-on-primary` is `#213183`, the stage canvas colour, so a spilled participation count would
    be invisible (about 1:1). Therefore:
    - **The fill never contains text.** Remove the count `<span>` from inside the fill.
    - Each row ends with a fixed count column after the track:
      `w-16 shrink-0 text-right text-xl font-bold tabular-nums`, coloured `text-fg` when the count is
      above 0 and `text-fg-muted` when it is 0. It replaces today's separate `0` span, so every row
      shows its count in the same place. `text-on-primary` / `text-on-success` are not used in bars
      at all.
    - Track `bg-surface-sunken rounded-full h-10 overflow-hidden` (unchanged shape).
    - Fills: correct `bg-success-solid`, incorrect `bg-border-strong`, participation `bg-primary`
      (the white pill on stage). Incorrect is `border-strong`, not `surface-sunken`, because a
      `surface-sunken` fill on a `surface-sunken` track would be invisible. Stage `border-strong`
      is `#8e98d0` / `#7d86c2` against a `#1a276b` / `#0f1436` track.
  - The `✓ Correct` label stays as text (`text-success-fg`).
  - "No answers" `text-fg-muted`.
  - **Word cloud (no new exception; minimum 20px).** **Confirmed** (`ResultsPage.tsx:73–80`): word
    sizes come from `sizeClass(count)`, a set of literal classes whose smallest step is already
    `text-xl` (20px). Keep it that way: `sizeClass` must never return a size below `text-xl`. If it is
    ever changed to compute a numeric size, clamp it with `Math.max(20, computedPx)`. The other text
    in `WordCloud` follows the stage rule too: the "Correct answer" line, the `(±n)` edit-distance
    note (class change only, keep the text byte-for-byte), "No answers submitted" and "N / M
    answered" all become `text-xl` (they are `text-base` / `text-sm` today). Correct words
    `text-success-fg underline decoration-2`, others `text-fg-secondary`. The cloud's panel
    `bg-surface rounded-xl`.
  - Numeric histogram: correct bucket `bg-success-solid`, others `bg-primary`.
  - **Heatmap** (`ResultsPage.tsx` ~321–363):
    - Tier → fill, as one constant object of literal strings (§5 static class rule):
      `full` → `bg-success-solid`, `partial` → `bg-warning-solid`, `any` (completeness tap) →
      `bg-primary`, `miss` → `bg-danger-solid`.
    - **Contrasting ring on every dot (Decided).** On stage, `primary` is white and `warning-solid`
      is gold, so those dots vanish over light parts of an image, and red dots are hard to see over
      dark parts. Each dot becomes two elements:
      - outer: today's absolutely positioned `div` (position, size and `translate` unchanged),
        `rounded-full ring-2 ring-canvas outline outline-1 outline-offset-2 outline-fg`, with **no
        opacity**, so the dark `canvas` ring and the light `fg` hairline outside it stay at full
        strength and at least one of them contrasts with any image pixel;
      - inner: `absolute inset-0 rounded-full` plus the tier fill, carrying the existing inline
        `opacity: Math.max(0.25, count / maxCount)`.
      (Putting the ring on the element that has the opacity would fade the ring to 25% too.)
      `outline-1` / `outline-offset-2` do not match the `focus-ring` guard rule, which bans only
      `outline-none` / `outline-0`. Dots are not focusable, so the global focus rule never applies to
      them.
    - Add a **text legend** under the image listing each tier with a swatch and count ("Full credit
      12 · Partial 5 · Miss 3", or "Taps N" for participation), `text-xl`. Each swatch is a small
      dot with the same ring/outline and fill classes as the heatmap dots, at full opacity.
    - Base image `border border-border`.
- **Game over:**
  - Title `text-display-2`, stats `text-heading-3`, histogram bars `bg-primary` on `bg-surface-sunken`.
  - `AnswerBar` (**Confirmed** `GameOverPage.tsx:65–87`): its count already sits in its own column
    outside the fill, so only colours change: track `bg-surface-sunken`, count `text-xl text-fg`
    (`text-success-fg` for the correct row, as today's green), fill as passed by the caller.
  - **No duplicated label (R17).** `AnswerBar`'s `label` prop is optional. Rows that already have a
    header line above the bar (multiple-choice / multi-select "A. <option>", click_region tier
    "Full credit" / "Partial" / "Miss") pass no label, so the letter or tier is shown once and the
    bar starts at the header's left edge. True/False bars have no header line and keep their
    `T` / `F` label.
  - T/F bars: true-correct `bg-success-solid`, wrong `bg-border-strong` (not red-700, and not
    `surface-sunken`, for the same track-visibility reason as above), with the ✓ label kept.
  - **click_region tiers (Confirmed: GameOver draws no dots).** `GameOverPage.tsx:232–262` sums
    taps per tier (ACCURACY only) and renders one `AnswerBar` per tier, with no image and no dots,
    so there is nothing to ring. Its `rows[].colorClass` values use the same tier → fill mapping as
    the Results heatmap (`full` → `bg-success-solid`, `partial` → `bg-warning-solid`, `miss` →
    `bg-danger-solid`; today `miss` is `bg-slate-600`, and it changes to match Results), so a tier
    has the same colour on both screens. The tier label above each bar becomes `text-xl
    text-fg-muted` (`text-success-fg` for Full credit). If a later change adds dots to GameOver, they must use the two-element ring structure
    above.
  - Grading badge as a `Badge size="lg"`.

### 8. Player

**Paper routes** (`JoinPage`, `NamePage`, `LoginPage`):
- Centred `max-w-sm` Card.
- Room-code input `text-heading-2 font-mono tracking-widest`.
- NamePage mode toggle → Segmented with `h-12` options.
- **Text-only buttons become ghost Buttons** (fixes the ~20px and ~36px tap targets). **Confirmed**
  sites, all raw `<button>` elements in `NamePage.tsx`: "Use local account instead" (`:161`), "← Back
  to NetID sign in" (`:200`) and "← Different room code" (`:210`). Each becomes
  `<Button variant="ghost" className="w-full">` (Player `md` = `h-12`), keeping its `onClick` and
  label text. They are buttons, not links, so they use `Button`, not `buttonClasses` on an `<a>`.
- "Sign in with UW NetID" (`NamePage.tsx:151`) is a real `<a>` and stays one, styled with
  `buttonClasses` (§5).
- Errors in a `danger-subtle` block.

**Game routes are paper, not stage (R4).** Player no longer uses `data-surface="stage"`: the
wrapper `div` described below stays (it still holds the banner, `<Outlet />` and the toggle), but
**without** the `data-surface` attribute, so every Player screen uses the same paper tokens as Host
and Admin in both themes. Where the text below says "stage" for Player, read "the `GameLayout`
wrapper". The toggle placement is unchanged (one toggle per route), although the original reason
for it (stage tokens) no longer applies.

**Game routes: one wrapper in every render branch.** **Confirmed** current shape: Player
`GameLayout` has two render returns. The error branch (`GameLayout.tsx:181`, shown when
`error && phase !== 'gameover'`) returns a `div`. The normal branch (`:193`) returns
`<GameContext.Provider>` wrapping the host-disconnected banner and `<Outlet />`, with no DOM
wrapper. The missing/expired-token and missing-code redirects (`:65–75`) run inside a `useEffect`
and are not separate render branches.
- Both returns render everything inside one `<div className="min-h-screen">` (R4: no
  `data-surface` attribute).
  In the normal branch, the div sits inside the Provider, around the banner and `<Outlet />`.
- Same rule as Host: no render path may return markup outside that wrapper.
- Error branch: message `text-title text-danger-fg`. The raw `Back to Join` button becomes
  `<Button variant="secondary">`. The error branch renders its own toggle (below).

**Theme toggle placement and routing (Player): same pattern as Host §7.**
Why: custom properties inherit through the **DOM**. A toggle rendered by `App.tsx` sits outside the
`GameLayout` stage wrapper, so on `/game/*` it would draw with *paper* tokens on top of the indigo
stage. Measured in the light theme: ghost icon `#31302e` on stage canvas `#213183` is **1.15:1**,
and the paper focus outline `#0075de` on it is **2.51:1** (fails the 3:1 non-text minimum). A toggle
on stage must therefore be a DOM descendant of the `data-surface="stage"` div.
- **Paper routes:** Player `App.tsx` defines `PaperThemeToggle`, rendered as a sibling of
  `<Routes>` inside `<BrowserRouter>` (`App.tsx` creates the `BrowserRouter` itself, per
  `player/src/CLAUDE.md`, so `App` cannot call router hooks).
  - It calls `useMatch('/game/:code/*')`. If that matches, it returns `null`. Otherwise it renders
    `<div className="fixed top-3 right-3 z-40"><ThemeToggle /></div>`.
  - Result: exactly one toggle on `/join`, `/login`, `/name/:code` and the `*` redirect, and none
    from `App` on `/game/*`.
- **Stage routes:** Player `GameLayout` renders the same
  `<div className="fixed top-3 right-3 z-40"><ThemeToggle /></div>` **inside the stage wrapper, in
  both render branches** (normal and error). It is the wrapper's last child, so it sits above the
  page content.
- Result: exactly one toggle on every Player route, always drawn with the tokens of the surface
  behind it (since R4 that is paper on every Player route).

**Top spacing:**
- Every page root (paper pages and every `game/` child page) gets `pt-16` minimum so content never
  sits under the toggle (`top-3` + `h-12` = 60px < 64px).
- The host-disconnected banner (`GameLayout`) becomes
  `bg-warning-solid text-on-warning text-body-sm font-semibold z-50`. It may cover the toggle
  while shown, which is accepted.

**All question screens:**
- Content in `mx-auto w-full max-w-md px-4`. Exception (R11): the multiple-choice screen is a
  full-viewport layout, `mx-auto w-full max-w-2xl min-h-dvh px-4 pt-16 pb-4 flex flex-col gap-3`
  (see "Player MC" below).
- Question label `text-eyebrow uppercase text-fg-muted` ("Question N of M"), kept.
- **No visible question (R15).** The Player question screen no longer shows the prompt text or the
  prompt image, in any question type; players read the question on the Host screen, which shows
  both (§7). The prompt text stays in the DOM as a screen-reader-only heading,
  `<h1 className="sr-only">{prompt}</h1>`, so screen-reader users still hear the question. *(Was:
  prompt `text-title text-fg` and prompt image `rounded-lg border border-border max-h-56`, added
  in T8.)* The click_region tap canvas is the answer surface, not the prompt image, and stays.

**Answer tiles (MC, T/F, multi-select) — coloured again since R6, letters only since R7.**
(R4's neutral tiles are superseded; earlier text is in git history.)
- **Shared mapping file**, byte-identical in Host and Player:
  `src/components/ui/answerTiles.ts` (a `.ts` class-helper file like `segmented.ts`, scanned by
  each app's Tailwind `content` glob). It exports:
  - `ANSWER_TILE_COLORS`: the 8 literal strings `'bg-tile-2 text-on-tile-2'` (A blue),
    `'bg-tile-4 text-on-tile-4'` (B green), `'bg-tile-6 text-on-tile-6'` (C orange),
    `'bg-tile-1 text-on-tile-1'` (D red), `'bg-tile-5 text-on-tile-5'`, `'bg-tile-7 text-on-tile-7'`,
    `'bg-tile-8 text-on-tile-8'`, `'bg-tile-3 text-on-tile-3'`, in that order;
  - `answerTileColor(i)` = `ANSWER_TILE_COLORS[i % 8]` and `answerLetter(i)` = A, B, C, …;
  - `ANSWER_TILE_BASE` = `'rounded-xl border-t-2 border-tile-edge/30 shadow-1 font-semibold min-w-0 break-words'`;
  - `TRUE_TILE` = `'bg-tile-4 text-on-tile-4'` (green), `FALSE_TILE` = `'bg-tile-1 text-on-tile-1'` (red).
  `diff host/src/components/ui/answerTiles.ts player/src/components/ui/answerTiles.ts` must be empty.
- Every `on-tile-N`/`tile-N` pair is ≥4.9:1 (§4, checked by `check:contrast` in both themes; the
  tile colours are the same in both). The letter on each tile is the identity cue besides colour.
- **Player MC — letters only, full viewport (R11).** The Player shows **only the letter** on each
  tile; the answer text and images are on the Host screen (R8). Layout, top to bottom inside the
  full-viewport container: question label + `TimerBar` (no visible prompt since R15), then the answer grid `grid grid-cols-2 auto-rows-fr gap-3 flex-1 min-h-[45dvh]`,
  which takes all remaining height (four options = a large 2×2; 2–3 options one row/partial row;
  5–8 options more rows, always 2 columns). Then the submitted/locked status line.
  - Tile: `cn(ANSWER_TILE_BASE, 'flex items-center justify-center', answerTileColor(i), state)`
    where `state` is `TILE_ENABLED` = `'hover:brightness-110 motion-safe:active:scale-95'` or
    `TILE_DISABLED` = `'saturate-50 brightness-75 cursor-not-allowed'` (dimmed ratios in §4,
    WCAG-exempt).
  - Letter: a `<span aria-hidden="true">` with `font-black leading-none
    text-[clamp(4rem,22vw,8rem)]` (`answerLetter(i)`); it carries no colour class, so it inherits
    `on-tile-N` from the tile and `cn` never has to merge an arbitrary font size against a colour.
    No shape glyph (R7).
  - **Accessible name:** each tile button gets `aria-label` = `` `${letter}: ${text}` `` where
    `text` is the option's text, or "image option" for an image option, so screen-reader users
    still get the answer even though it is not shown.
  - Logic unchanged: `submit({ selectedIndex: i })`.
  - R3's `MC_GRID_COMPACT` / `MC_GRID` / short-text heuristic are removed: with letters only,
    tiles can never be too cramped for 2 columns.
- **Multi-select is letter-only too (R12):** see "Player multi-select" below.
- **Player T/F:** True `cn(ANSWER_TILE_BASE, TRUE_TILE, 'min-h-24 text-heading-2 …', state)` with
  ✓ "True"; False with `FALSE_TILE` and ✗ "False" (✓/✗ are not shape glyphs; they stay, `aria-hidden`).
- **Player multi-select (R12: letters only, full viewport).** Same container, prompt and grid as
  Player MC, plus the "Select all that apply" line above the grid and the Submit button below it;
  the grid is `grid grid-cols-2 auto-rows-fr gap-3 flex-1 min-h-[40dvh]` (40, not 45, to leave
  room for Submit). Each tile is `relative`, shows only the large letter (same span classes as
  MC), and has the same `aria-label` (`` `${letter}: ${text}` ``) plus `aria-pressed`. Tiles use
  `answerTileColor(i)`. Selected: a ✓ badge in the corner (`absolute top-2 right-2 flex h-9 w-9
  items-center justify-center rounded-full bg-fg text-canvas text-xl font-black`,
  `aria-hidden`; fg/canvas ≥13:1), so the letter stays visible, and a selection ring `ring-4 ring-fg`, drawn outside the tile against the canvas (fg on canvas
  ≥13:1, so selection is visible next to every tile colour in both themes; `ring-offset-*` is
  banned by the `focus-ring` guard rule). After submit/lock,
  unselected tiles take `TILE_DISABLED`; selected tiles keep full colour and the ring.
- After submit or lock: tiles keep `disabled` and `aria-disabled`.
- **Glyph encoding (applies to every glyph T9 adds: ▲ ◆ ● ■ ✓ ✗ ○ and the like, in all apps):**
  write them as literal UTF-8 characters in the source, or as JS `\u` escapes inside a JS string
  (`{'▲'}`). Never use numeric HTML entities (`&#9650;`, `&#10003;`): `#9650` matches the
  `hex` guard rule (§9). Mark glyphs `aria-hidden="true"` where the text next to them already says
  the same thing (the letter, "True", "Correct").
- Image options inside tiles: `rounded-sm bg-qr-plate/90 p-1` behind the image, so transparent
  PNGs read on the dark-theme surface too.

**Multi-select:** tile-coloured since R6; see "Player multi-select" in the answer-tiles section
above. (The original neutral/`bg-primary` treatment is superseded.)

**Submit buttons:** Player primary Button `w-full h-14 text-heading-3` (paper `primary` blue since R4).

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
  | `focus-ring` | `\bfocus(-visible)?:(ring\|outline-none)\b\|\bring-offset-\|\boutline-(none\|0)\b` | leftover per-element focus rings, plus bare `outline-none` / `outline-0`, which would silently delete the global focus outline (see below) |
  | `radius-removed` | `\brounded(-[a-z]{1,2})?-3xl\b` | `rounded-3xl` and its side/corner forms, which generate nothing once `borderRadius` is replaced (§2) |

  (`\|` above is a table escape. In the script it is a plain `|`. `\x60` is a backtick.)
- **Why bare `outline-none` is banned:** `.outline-none` (one class) and `:focus-visible` (one
  pseudo-class) have equal specificity, and Tailwind emits utilities after `@layer base`, so the
  utility wins and the element has no focus outline at all. No T9 element needs `outline-none`:
  `:focus:not(:focus-visible)` already removes the outline for mouse clicks.
- **Glyph entities:** the `hex` rule matches numeric HTML entities such as `&#9650;`. The fix is in
  the source (literal characters, §8), not an exemption in the guard.
- **`dark-variant` false positives, and how to avoid them.** The rule matches the four characters
  `dark:` after whitespace, a quote, a backtick, `{` or `:`, so it also flags plain TypeScript that
  uses `dark` as an *unquoted* identifier followed by a colon: an object key (`{ dark: Sun }`), a
  type member (`dark: boolean`), or a named argument in an object literal. `theme.ts` and
  `ThemeToggle.tsx` are scanned, so this is the likely place to trip it. Write the code so it never
  happens; there is no exemption mechanism:
  - compare string values (`t === 'dark'`, `getTheme() === 'dark'`) and use the `'light' | 'dark'`
    union type, which never puts a colon after `dark`;
  - name booleans `isDark`, never `dark`;
  - if a map keyed by theme is ever needed, quote its keys (`{ 'light': Moon, 'dark': Sun }`):
    `'dark':` does not match, because the character after `dark` is a quote, not a colon.
  The spec's own code (`theme.ts`, ThemeToggle) needs none of these; the note is for whoever
  writes it.
- **Output:** one line per hit, `path:line: [rule] matched-text`, then a summary. Exit 1 if there
  are any hits. Otherwise print `check:ui OK (<n> files)` and exit 0.
- **Confirmed** baseline: today the only `hex`/`colour-fn` hits are the `body` rules in the three
  `src/index.css` files, which §3 removes. There are no `dark:` usages. The `palette` rule will hit
  roughly 980 lines until §6–§8 are done. `focus-ring` and `radius-removed` have no recorded
  baseline. Expect `focus-ring` hits in today's primitives (e.g. the indigo focus rings on
  `input.tsx`); §5 removes them.

**`scripts/check_contrast.mjs`** (Node ≥ 18, built-ins only):
- Parses `frontend/shared/theme/tokens.css`. It reads only declarations whose value is exactly three
  integers 0–255 (an RGB triplet) and skips everything else (`--shadow-*`, `color-scheme`, the
  `@layer base` rules).
- **Matching blocks to scopes:** one selector can head more than one block. For example,
  `[data-surface="stage"]` is both the stage token block and the `@layer base` rule that paints the
  stage background. For each of the four scope selectors, the script collects triplet declarations
  from **every** block whose selector text equals that scope's, after whitespace is normalised. It
  includes blocks nested in `@layer` and lets a later declaration win, as the cascade does. It must
  not take only the first or last matching block.
- **Sanity check:** if any of the four scopes yields zero triplet declarations, the script exits
  non-zero with a parse error rather than reporting a vacuous pass.
- **Builds four complete token sets by layering scopes the way the cascade does:**
  - `light` = the `:root, [data-theme="light"]` block;
  - `dark` = `light` overlaid with the `[data-theme="dark"]` block;
  - `stage-light` = `light` overlaid with the `[data-surface="stage"]` block;
  - `stage-dark` = `dark` overlaid with the `[data-surface="stage"]` block, then the
    `[data-theme="dark"] [data-surface="stage"]` block.

  So a token the stage forgets to override is still checked, using the inherited paper value. That
  is exactly the case C1 found.
- Computes WCAG 2.1 ratios for this pair list, in every set (45 pairs per set; 90 total since R5 removed the two stage sets, 180 before):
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
- The expected result for the §4 values is in §4 (90 pairs since R5, 0 failures). Commit the output as
  `docs/ui/contrast-report.md`.

**Shot list (13 canonical screens):** PNG, browser at 100% zoom. "Before" shots were captured manually by the user; "after" shots were captured at the exact viewports below (1× scale) from the nginx build, in light and dark.

| File stem | App / screen | Viewport |
|---|---|---|
| `player-join` | Player `/join` | 390×844 |
| `player-question-mc` | MC question **with image options** | 390×844 |
| `player-question-click-region` | click_region with a tap placed | 390×844 |
| `player-results` | per-question result | 390×844 |
| `host-home` | Host `/home` | 1920×1080 |
| `host-lobby` | lobby with QR and a few players | 1920×1080 |
| `host-question` | question with a prompt image | 1920×1080 |
| `host-question-click-region` | click_region question with its image large on the projector (R18; after only, no "before") | 1920×1080 |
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
   **Gate:** every app still type-checks. Run `npm --prefix frontend/<app> run build` for each of
   `admin`, `host`, `player`; all three must be green (classes that generate no CSS are not type
   errors).
3. Primitives per app (§5), **together with the mechanical call-site migrations they force**, so
   TypeScript is never left broken between steps:
   - every `variant="default"` → `variant="primary"` and `variant="outline"` → `variant="secondary"`
     in all three apps (a call site that omits `variant` needs no change; the default is now
     `primary`);
   - every Player `size="sm"` → `size="md"` (**Confirmed** today: none exist, but `tsc` will list
     any that appear before implementation);
   - nothing else at the call sites (styling, layout and new primitives like Badge/Segmented belong
     to step 4).
   `tsc -b` reports every leftover call site, because the old names are no longer in the unions.
   **Gate:** `npm --prefix frontend/<app> run build` green for all three apps before step 4 starts.
4. Migrate Admin (§6), then Host paper, then Host stage (§7), then Player (§8). After each app,
   verify **that app only**: `npm --prefix frontend/<app> run build` and
   `node scripts/check_ui_tokens.mjs <app>`. The per-app guard must be at 0 hits before moving to
   the next app. Run the root `npm run build` (all three in sequence) once, after the third app
   (Player) is migrated.
5. Guards fully green (`npm run check:ui` without an argument, `npm run check:contrast`), contrast
   report committed (§9).
6. Manual verification (below), then after-screenshots.
7. Context-hierarchy sync (per `.claude/rules/context-sync.md`; edit stale lines only):
   - `frontend/CLAUDE.md`: "share nothing" is no longer true (`shared/theme/`); the config table
     changes (preset, `fs.allow`, Inter); the emitted-config note.
   - each `src/CLAUDE.md`: `index.css`; theme bootstrap; Player viewport.
   - each `components/CLAUDE.md`: new primitives, renamed Button variants, `buttonClasses` (and the
     rule that links stay `<a>`), Button `xl` and Badge `tone`/`size`, `CardTitle`, the
     `segmented.ts` class helpers, ThemeToggle; Player Button lost `sm`.
   - each `src/CLAUDE.md`: `App.tsx`'s `PaperThemeToggle` (Host and Player).
   - each `lib/CLAUDE.md`: `cn` now uses `extendTailwindMerge` with the custom font sizes and
     shadows.
   - each `pages/CLAUDE.md` where layout/stage notes change.

## Verification

- [ ] `npm run build` green for all three apps. None of these exist:
      `frontend/<app>/{tailwind,vite}.config.{js,d.ts}`, `frontend/<app>/tsconfig.node.tsbuildinfo`,
      `frontend/shared/theme/*.{js,d.ts}`.
- [ ] `npm run check:ui` and `npm run check:contrast` exit 0 when run from the stock macOS shell (and
      from Linux/CI). The contrast report shows 90 pairs (R5), 0 failures, and is committed as
      `docs/ui/contrast-report.md`.
- [ ] `diff` host vs admin for `button.tsx`, `card.tsx`, `input.tsx`, `select.tsx`, `textarea.tsx`,
      `badge.tsx`, `segmented.ts`, `ThemeToggle.tsx` and `src/lib/utils.ts` is empty.
- [ ] `check:ui` self-test: temporarily add `outline-none`, `rounded-3xl` and `&#9650;` to any
      scanned file; each is reported (`focus-ring`, `radius-removed`, `hex`). Also add
      `const x = { dark: 1 };` (reported as `dark-variant`) and `const y = { 'dark': 1 };` (not
      reported). Revert.
- [ ] Build gates (§10): after step 2 and again after step 3, `npm --prefix frontend/<app> run build`
      is green for all three apps; during step 4, each app's own build and
      `node scripts/check_ui_tokens.mjs <app>` are green before the next app starts; the root
      `npm run build` is run after Player and is green.
- [ ] No dynamically built token classes: both commands (from the repo root, any shell) print
      nothing. `git grep` uses git's own regex engine, so it behaves the same on macOS and Linux.
      **Confirmed** both print nothing today, and both flag the sample lines
      `` className={`bg-tile-${n}`} `` and `'text-' + tone`.

      ```sh
      git grep -nE '(bg|text|border|ring|outline|fill|stroke|accent|decoration|shadow|from|via|to)-[a-z0-9-]*\$\{' -- 'frontend/*/src'
      git grep -nE "['\"](bg|text|border|ring|outline)-[a-z0-9-]*['\"] *\+" -- 'frontend/*/src'
      ```
- [ ] Answer tiles (R3, R6, R7): a 4-option MC shows A blue, B green, C orange, D red on **both**
      the Host question screen and the Player phone, with letters only; the Player shows no
      question text or prompt image in any question type (R15) (no ▲◆●■); an 8-option MC
      continues E purple, F pink, G teal, H gold. Every label readable in both themes. True is
      green with ✓, False red with ✗, on both apps. Player MC (R11) at 390×844: only the letters
      A–D, no text or images; a large 2×2 grid filling the space below the prompt; letters roughly
      a quarter of the tile width; VoiceOver/TalkBack reads "A: <answer text>". Multi-select (R12)
      is letter-only too: tapping toggles the ring and corner ✓, the letter stays visible, Submit
      sits below the grid. After submit/lock,
      Player tiles dim; selected multi-select tiles keep colour,
      ✓ and the ring. `diff host/src/components/ui/answerTiles.ts player/src/components/ui/answerTiles.ts`
      prints nothing.
- [ ] Host question layout (R8, R13, R18) at 1920×1080, both themes: answers are a full-width 2×2
      grid in roughly the bottom third, tiles filling their cells, separated by a hairline.
      Answer text (R20) wraps inside its tile with no clipped lines at 1920×1080, 1280×800,
      1280×720 and 1024×768, including the 102-character sample answer in
      `ai_dev_with_claude_code.json`; the meta line wraps without reaching the corner card; question, image, timer, count and
      buttons fit above it with no page scroll. Repeat with a ~250-character question plus a tall
      prompt image, and with a 6-option question: the image shrinks, nothing overlaps the answer
      grid, and the question text is at least 28px. Image questions (R18): the prompt image fills
      the space between the timer and the count/buttons row without distortion; a click_region
      question shows its tap image large on the projector (≈700px tall at 1080p, no answer
      grid) and nothing overlaps the timer, text, corner card or controls; the corner QR panel is top-right on the question screen (bottom-right on the
      others) and overlaps nothing; answer text is readable from the back of the room.
- [ ] Corner panel (R14): at ≥1024px wide the full card (QR + room code + toggle) shows and
      overlaps nothing on every Host game screen; resize below 1024px and it becomes a one-row
      "Room CODE" pill with the toggle, no QR, still not covering the question header or buttons;
      the switch happens on resize with no reload and the game keeps running.
- [ ] Button-styled links: in the accessibility tree, Host `LoginPage` and Player `NamePage` "Sign in
      with UW NetID" are role **link**, look like the primary `lg` Button, and navigate as before
      (Player still saves `joinRoomCode`). While Host `LoginPage` is `loading`, its link is greyed
      (`aria-disabled`), unclickable and skipped by Tab.
- [ ] Player `NamePage` "Use local account instead", "← Back to NetID sign in" and "← Different
      room code" are ghost Buttons at least 48px tall.
- [ ] Badge: `<Badge>` with no props renders as `neutral` / `sm`. Host HomePage "My Sessions" and
      Admin `/sessions` show the same tone for the same status (LOBBY neutral, IN_PROGRESS success,
      COMPLETED primary, ABANDONED danger on Admin).
- [ ] ThemeToggle box: computed size 40×40 px in Host/Admin and 48×48 px (circle) in Player, with
      0 horizontal padding and the icon centred, in both themes and on stage.
- [ ] `theme.ts` init without bootstrap: temporarily remove the inline script from one app's
      `index.html`, set the OS to dark, clear storage, reload: the page is dark, `<html>` has
      `data-theme="dark"`, the toggle shows `Sun` with `aria-pressed="true"`, and the first click
      turns the page light. Restore the script.
- [ ] Host results answer bars: on a participation (COMPLETENESS) multiple-choice question where one
      option has 1 answer out of 30, its count is readable in the count column, in both themes. No
      bar fill contains text. Incorrect fills are visible against the track. Zero-count rows show
      `0` in the same column.
- [ ] Host results heatmap: with a click_region image that has both near-white and near-black areas,
      dots of every tier (full, partial, miss; and `any` on a COMPLETENESS question) are visible over
      both areas, in both themes. Faint (low-count) dots still show a full-strength ring. Legend
      swatches match the dots. GameOver tier bars use the same three colours as the Results dots.
- [ ] Host word cloud: a fill-in-the-blank result with one dominant answer and several single
      answers. The smallest word, and all other text in the cloud, has a computed `font-size` of at
      least 20px (covered by the stage typography check too).
- [ ] Lobby auto-advance switch: the track border is visible against the stage in both states and
      both themes, and the knob stays fully inside the border at both ends.
- [ ] `cn` merge check: the rendered Player Submit button's `class` contains both `text-on-primary`
      and `text-heading-3`, and its label is visible on the white stage pill.
- [ ] Preset defaults: an element with a bare `border` class shows the hairline `border` colour (not
      an fg-coloured line), and input placeholders render in `fg-muted` in both themes.
- [ ] Fresh profile / cleared storage, OS set to dark → each app opens dark; OS light → light. No
      flash of the other theme on hard reload.
- [ ] With nothing stored, flipping the OS theme live switches an open app.
- [ ] Click the toggle → theme flips, `localStorage['buzzer-theme']` is set, reload keeps it, and
      flipping the OS no longer changes it.
- [ ] Under nginx (`:8080`), a second tab of another app follows a toggle (`storage` event), and
      that tab's toggle icon and `aria-pressed` update too.
- [ ] With nothing stored, flipping the OS theme also updates the toggle's icon and `aria-pressed`.
- [ ] Storage blocked (DevTools → Application → block site data, or cookies disabled): no console
      errors; each click flips the theme (light → dark → light, never stuck); after a click,
      flipping the OS does not override it until reload.
- [ ] Keyboard only, in both themes: Tab through every route of every app; every interactive element
      shows the focus outline (blue on paper, gold on stage); no mouse-click focus rings.
- [ ] ThemeToggle in the browser accessibility tree (DevTools → Accessibility): name "Dark theme",
      role button, pressed state flips on each click; the name never changes.
- [ ] Host toggle placement: exactly one toggle on every paper route, overlapping nothing at 1280×800
      and 1920×1080. On `/game/:code/*` it appears only inside the bottom-right panel. On the
      `GameLayout` error screen (open `/game/ZZZZZZ/lobby` for a room that doesn't exist) it is at the
      top right, and the screen uses stage colours.
- [ ] Player `GameLayout` error screen uses paper colours (R4), and the toggle is visible.
- [ ] Player toggle placement: exactly one toggle on every route. On `/game/:code/*` no element has
      `data-surface="stage"` (R4); every Player screen matches Host/Admin paper in both themes.
- [ ] Host `/games` (R1): "Back to Home" is reachable by Tab, shows the focus outline, and Enter
      opens `/home`. Host `/home` (R10, R16): single column (no two-column grid, no sticky card),
      one centred `max-w-2xl` column with nav and cards edge-aligned; the Roster nav button still
      works. Host roster and Manage Games (R16): the content column is centred on wide screens.
- [ ] Host stage typography: in DevTools, no element on a stage route has a computed `font-size`
      below 20px except the corner panel's "Room Code" label.
- [ ] Status surfaces readable in both themes: Player click_region image-load error box (point
      the question at a broken image; paper since R4), Host question "Locked" badge (stage), Player
      result "Incorrect" / "Close!" text (paper since R4).
- [ ] Player at 390px: no horizontal scroll, every tap target ≥48px, pinch-zoom works.
- [ ] Host at 1920×1080 on a projector or TV from ~8 m, both themes: question, room code, counts,
      answer tiles and legend readable. No route in any app has `data-surface` (R5).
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
- **Blocked storage forgets the choice on reload.** With `localStorage` unavailable, a manual
  toggle lasts only for that page (`chosenThisPage`). After reload the OS preference applies again.
  Accepted: there is nowhere else to persist it without cookies.
- **Three toggle render sites per app with a `GameLayout`.** Host and Player each render the toggle from
  `App.tsx` (paper) and from both `GameLayout` branches (stage). A future route or `GameLayout`
  branch that forgets one shows zero toggles, or two. The `useMatch` pattern and the "every render
  branch" rule in §7/§8 are the mitigation, and the Verification placement checks catch it.
- **Segmented ARIA is not enforced by code.** As class helpers, `segmented.ts` cannot add
  `aria-pressed`/`aria-current`. Each caller must, per §5. The keyboard/accessibility-tree pass in
  Verification is the only check.
- **Pinch-zoom enabled:** a stray pinch can zoom mid-question. This is the accessible trade-off.
- **Tile boundaries in dark mode are ~3:1** (R6). A–D fills against the dark canvas measure
  A blue 2.97, B green 3.51, C orange 3.30, D red 3.19, and ≥4.61 against the light canvas. The tile's own label (≥4.9:1) identifies the control, so WCAG 1.4.11 is met by the text;
  the fill edge is supplementary. Gold (H, 8th option only) is 1.54 against the light canvas;
  accepted for the same reason.
- **Results colours differ from answer colours.** Host results bars keep the semantic
  correct/incorrect fills (§7), not the A–D tile colours. Intentional (results show correctness),
  but a host may expect "the blue bar" for A; the letters are shown on every bar.
- **Player MC depends on seeing the Host screen** (R11). Letters only means a player who cannot
  see the projector (remote, seated badly, low vision without a screen reader) cannot tell the
  answers apart; screen-reader users get the text through `aria-label`. Accepted by the user: the
  Host screen is the source of the answer text, as in classroom game shows.
- **Corner panel moves between phases** (R8): top-right on the question screen, bottom-right
  elsewhere. A host who looks for the QR code in one place sees it jump; accepted so the answer
  grid can span the full width.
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

## Revision log (Goldfish test 2)

Goldfish test 2 (fresh session, 2026-10-04) loaded only this spec and the frontend context
hierarchy. It recomputed all 180 contrast pairs from the §4 tables: 0 failures, and every quoted
minimum matched. It found the gaps below. Scope is unchanged.

| Finding | Problem | Resolution (section) |
|---|---|---|
| G1 | Player `App.tsx` rendered the toggle on every route, so on `/game/*` it sat outside the stage wrapper and drew with paper tokens on indigo: icon 1.15:1, focus outline 2.51:1 (light theme). This contradicted the "toggle is visible" check. | Same pattern as Host: `PaperThemeToggle` with `useMatch` in `App.tsx`, and a toggle inside the stage wrapper in both `GameLayout` branches (§8). New placement check (Verification). |
| G2 | `theme.ts`: the OS and `storage` listeners didn't notify subscribers (stale icon / `aria-pressed`). `toggleTheme()` read the resolved theme, so with blocked storage it set the same theme on every click. | Applied vs resolved theme split; `getTheme()` returns the applied theme; all changes go through `applyTheme`, which notifies; `chosenThisPage` flag; ThemeToggle uses `useSyncExternalStore` (§2, §5). Verification for OS/cross-tab icon sync and blocked storage; risk recorded. |
| G3 | Segmented was "component or class pattern", undecided, and missing from Player's primitive list although NamePage uses it. | Decided: class helpers `segmentedTrack` / `segmentedOption(active)` in `segmented.ts`, exact classes for Host/Admin and Player, ARIA left to the caller (§5). Added to the `diff` list (Verification); risk recorded. |
| G4 | Bare `outline-none` / `outline-0` beat the global `:focus-visible` rule (equal specificity, utilities emitted later), and the guard didn't catch them. | `focus-ring` rule extended, with the reason (§9). Guard self-test (Verification). |
| G5 | "Title `text-heading-3`" had no element: there is no `CardTitle`. | New `CardTitle` export (`<h2>`), in all three apps (§5). |
| G6 | Player Button dropped `sm` without saying what happens to existing call sites, or whether `active:scale-95` stays. | `sm` removed from the type, so `tsc -b` finds the call sites, which become `md`; exact md/lg classes; press feedback kept as `motion-safe:active:scale-95` (§5). |
| G7 | Cross-reference "radius rules in §4" pointed at the token tables. Replacing `borderRadius` silently drops `rounded-3xl`. | Reference fixed to §5–§8; new `radius-removed` guard rule (§2, §9). |
| G8 | `[data-surface="stage"]` heads two blocks in `tokens.css`, so a first/last-block parser is wrong. Numeric HTML entities for glyphs (`&#9650;`) trip the `hex` rule. | Contrast parser merges every matching block and fails on an empty scope (§9). Glyphs written as literal characters or JS `\u` escapes (§8, §9). |

## Revision log (Goldfish test 3)

Goldfish test 3 (fresh session, 2026-10-04) loaded only this spec and the frontend context
hierarchy. It confirmed in `node_modules` that Tailwind is 3.4.19 and that its `theme()` function
replaces `<alpha-value>` with 1 (so the preflight `borderColor.DEFAULT` from C9 is valid CSS), and
that tailwind-merge's size pattern accepts `xs`…`2xl`. It found the gaps below. Resolving them
added three source-confirmed facts, marked **Confirmed** where they appear: the only `<a>` elements
in the apps, the word cloud's class-based sizing, and GameOver's tier bars. Scope is unchanged.

| Finding | Problem | Resolution (section) |
|---|---|---|
| H1 | "MC uses `tile-(i % 8 + 1)`" invited runtime class names (`` `bg-tile-${n}` ``), which Tailwind never generates. Tiles would be transparent, and neither the build nor `check:ui` would notice. | General static-class rule (§5). Exact `TILE_CLASSES` (8 literal strings), `TILE_GLYPHS` and index table; T/F as literals (§8). Badge tones, heatmap tiers and Button variants are constant objects of literal strings (§5, §7). Two tested `git grep` checks plus a tile check (Verification). |
| H2 | `Button` renders only `<button>`, but the spec asked for button-styled `<a>` OAuth links and called NamePage's text buttons "links". | `buttonClasses({ variant, size })` exported from `button.tsx` and used by `Button` (byte-identical Host/Admin, own Player copy); `aria-disabled:` styling for links. **Confirmed** the only `<a>` elements (Host `LoginPage.tsx:81`, Player `NamePage.tsx:151`) and the three NamePage text buttons, each with exact treatment (§5, §8). Host HomePage pills corrected: two `Link`s plus a disabled-capable Roster `<button>` (§5). Verification for link role, loading state and tap size. |
| H3 | On stage, `primary` is white and `warning-solid` gold, so heatmap dots vanished over light image areas, and red over dark ones. | Two-element dots: an outer ring at full strength (`ring-2 ring-canvas` plus an `outline-fg` hairline) and an inner fill carrying the opacity; legend swatches match. GameOver **Confirmed** to have tier bars, not dots, and now uses the same tier colours (`miss` slate → `danger-solid`) (§7). Verification with a mixed-contrast image. |
| H4 | The word cloud might go below the 20px stage rule. | No new exception. **Confirmed** `sizeClass` already bottoms out at `text-xl`; the spec now requires that floor (`Math.max(20, …)` if it ever becomes numeric), and the cloud's other small text becomes `text-xl` (§7). Verification item. |
| H5 | The participation count used `text-on-primary` (= stage canvas colour) inside a fill only 4% wide at minimum, so it could spill onto the track and vanish. | **Confirmed** today's in-fill placement. Fills never contain text; every row has a fixed `text-fg` count column (`text-fg-muted` for 0). Also fixed while there: incorrect fills were `surface-sunken` on a `surface-sunken` track (invisible), now `border-strong`, including GameOver's T/F wrong bars (§7). Verification item. |
| H6 | Renaming variants in step 3 left `tsc` red until all of step 4 finished, which contradicted "after each app: `npm run build`". | Step 3 includes the mechanical `default`/`outline`/`sm` call-site renames; build gates after steps 2 and 3; per-app `npm --prefix frontend/<app> run build` plus the per-app guard during step 4; root build after Player (§10). Verification item. |
| Minor: Badge | Prop name, default tone and Host status map unstated. | `tone` (default `neutral`), `size` (default `sm`), `BadgeTone` export; one session-status → tone map shared by Admin `SessionsPage` and Host `HomePage` (§5). |
| Minor: ThemeToggle | "Uses the ghost styling" didn't say how, or what happens to `md`'s horizontal padding. | Raw `<button>` with `cn(buttonClasses({ variant: 'ghost', size: 'md' }), 'h-10 w-10 p-0')` (Host/Admin) or `'w-12 p-0'` (Player); 20px icon (§5). Size check (Verification). |
| Minor: `theme.ts` init | Without the bootstrap, `getTheme()` could report a theme that wasn't painted. | On module initialization, `applyTheme(resolveTheme())` if `data-theme` is missing or invalid, with no storage write (§2). Verification with the bootstrap removed. |
| Minor: guard false positive | `dark-variant` matches unquoted `dark:` object keys and type members in scanned TS. | Documented avoidance: string comparisons, `isDark` naming, quoted keys; no exemption (§9). Added to the guard self-test (Verification). |
| Minor: lobby switch | The off track was about 1.2:1 against the stage canvas. | `border-2 border-border-strong` in both states (4.12 / 4.80 vs stage canvas), knob travel adjusted (§7). Verification item. |

## Revision log (manual testing, R1–R4)

Manual browser testing of the implementation (2026-10-04) produced four refinements, decided by
the user. R4 supersedes the original Player stage and tile decisions; Host stage is unchanged.

| Finding | Problem | Resolution (section) |
|---|---|---|
| R1 | Host `/games` had no visible way back to `/home` except the browser Back button. | Button-styled `Link` "Back to Home" (`buttonClasses` ghost/sm), same wording as `RosterPage` (§7). |
| R2 | Host `/home` was one narrow column; the create-room controls sat below the session list, far down the page. | Two-column layout from `lg`: "Start a game" first (sticky), "My Sessions" second, nav and Sign Out in a header row; single column below `lg` with the start workflow first (§7). |
| R3 | Player MC options were a vertical list that wasted width. | Responsive `auto-rows-fr` grid: 2×2 for short text options at any width, otherwise one column on phones and two from `sm`; MC container widens to `sm:max-w-2xl` (§8). |
| R4 | Player's saturated tiles and indigo stage felt like a different product from Host/Admin. | Player game routes are paper (no `data-surface`); MC/T-F tiles are neutral surfaces with glyph + letter; disabled tiles use `surface-sunken`/`fg-muted` instead of a filter; selected multi-select options stay `primary` after submit. `tile-*` tokens kept but unused. Supersedes Technical Plan #3–#4, the "Gameplay on plain paper" alternative row (for Player), and the §8 tile mapping (§4, §8, Verification, risks). |

## Revision log (manual testing, R5–R9)

A second round of manual testing (2026-10-04). Decided by the user: one cohesive neutral theme
across Host, Player and Admin, with the answer choices as the strong game colour.

| Finding | Problem | Resolution (section) |
|---|---|---|
| R5 | Host gameplay still used the indigo stage, so the projector looked like a different product. | Stage removed everywhere: no `data-surface` in either `GameLayout`; both stage blocks (and the stage `@layer base` rule) deleted from `tokens.css`; `check_contrast.mjs` builds two sets (90 pairs). Host sizing rules kept. (Technical Plan #3, reading note at the top of Detailed Implementation, §4, §7, §9.) |
| R6 | R4's neutral tiles made answers hard to tell apart at a glance. | Tiles coloured again with the existing `tile-*` tokens, fixed mapping A blue, B green, C orange, D red (then purple, pink, teal, gold), shared by Host and Player through a byte-identical `components/ui/answerTiles.ts`. Multi-select tiles coloured too, with a ✓ and ring for selection (Technical Plan #4, §4, §8). |
| R7 | Shape glyphs (▲◆●■) added noise next to the letters. | Glyphs removed; A, B, C, … only. Presentation only: payloads still use the option index (§8). |
| R8 | The Host question screen showed no answers, so the room had to read options off their phones. | Bottom ~25% of the screen is a full-width coloured 2×2 answer grid (≈38% for 5–8 options); info region above with a smaller image cap; corner panel top-right on the question phase (§7). |
| R9 | Player MC needed to match the Host. | Player keeps the R3 responsive grid and uses the same coloured A/B/C/D tiles and mapping (§8). |

## Revision log (manual testing, R10–R11)

Third round of manual testing (2026-10-04), decided by the user.

| Finding | Problem | Resolution (section) |
|---|---|---|
| R10 | R2's two-column, sticky Host Home layout was not liked. | Reverted: `HomePage.tsx` restored to the committed single-column T9 version (`622c912`). R1 (Games "Back to Home") is unaffected (§7, Verification). |
| R11 | The Player MC screen felt small and left unused space; the answer text duplicates the Host. | Player MC tiles show only a very large letter (A, B, C, D) in the shared tile colours; the grid fills the remaining viewport (`min-h-dvh` container, `flex-1` grid, always 2 columns); the answer text moves to an `aria-label`. R3's compact-grid heuristic removed. Host keeps letters + text (R8). (§8, Verification, risks.) |

Confirmed unchanged from R5–R9 and re-verified this round: colours A blue `tile-2`, B green `tile-4`,
C orange `tile-6`, D red `tile-1` from the shared `answerTiles.ts`; the Host full-width 2×2 answer
grid with letters and text in the bottom ~25%.

## Revision log (manual testing, R12–R13)

Fourth round of manual testing (2026-10-04), decided by the user.

| Finding | Problem | Resolution (section) |
|---|---|---|
| R12 | Player still showed answer text in **multi-select** tiles (the example the user saw was the hardware game's multi-select question); R11 had covered only multiple-choice. | Multi-select tiles are letter-only too, in the same full-viewport 2-column grid; selection is a corner ✓ badge plus the ring, so the letter stays visible; answer text stays in `aria-label`. T/F keeps "True"/"False" (those words are the choice identity; there are no letters). (§8, Verification.) |
| R13 | Host question text could grow into the answer grid: the info region had a fixed share of the height but nothing stopped its content from overflowing it. | `stage-question` becomes `clamp(1.75rem, min(3vw, 5.5vh), 3.5rem)`; the prompt is `max-w-7xl`; prompt text and image sit in a `flex-1 min-h-0 overflow-y-auto` area where the image shrinks first; a hairline and padding separate the answer grid. (§2 type scale, §7, Verification.) |

## Revision log (manual testing, R14)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R14 | The QR / room-code card took a lot of space on smaller Host windows. | Responsive card at the `lg` breakpoint (the one the question screen already uses for its panel gutter): full card at `lg`+, compact room-code pill with the toggle below it (QR hidden via `hidden lg:block`); extra top padding on the question screen below `lg`. CSS only. (§7, Verification.) |

## Revision log (manual testing, R15)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R15 | The Player screen repeated the question that the Host already shows. | Prompt text and prompt image removed from every Player question type; "Question N of M" and the timer stay; the prompt remains as an `sr-only` heading for screen readers. Logic unchanged. (§8, Verification.) |

## Revision log (manual testing, R16)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R16 | Host Home, Course Roster and (follow-up) Manage Games felt left-anchored on desktop. Roster's `max-w-5xl` root had no `mx-auto`; Home was centred but only 512px wide, with the nav pills at that column's left edge. | Roster and Host Games roots get `mx-auto w-full`; Home's nav and cards share one centred `max-w-2xl` wrapper. Card and form text alignment unchanged. (§7, Verification.) |

## Revision log (manual testing, R17)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R17 | Game Over question cards showed each option's letter twice ("A. DRAM main memory", then "A" beside the bar); tier rows likewise ("Full credit", then "F"). | `AnswerBar` label optional; omitted wherever a header line already names the row. T/F keeps `T`/`F`. (§7 Game over.) |

## Revision log (manual testing, R18)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R18 | The Host answer grid was too short (2×2 tiles ≈100px at 1080p) and images were small; click_region questions showed no image on the projector at all (only phones rendered `config.image`). | Answer region 33 vh (42 vh for 5–8 options) with larger letters and text; count and buttons briefly shared one row (reverted in R19); the media `<img>` fills the remaining prompt area (`flex-1`, `object-contain`, `min-h-[20vh]`); click_region shows its tap image on the Host; all question types use the full-viewport layout. (§7, Verification.) |

## Revision log (manual testing, R19)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R19 | The user wants the answered count and "Answers locked" status above the Lock/Unlock and Show Results buttons, never beside them. | Status block is `flex flex-col items-center gap-3` at every width; it no longer wraps into a row. The media keeps the rest of R18's space. (§7.) |

## Revision log (mean review fixes, R20)

| Finding | Problem | Resolution (section) |
|---|---|---|
| R20 (review #3) | Host answer text was a fixed 40px, 2-line clamp in a tile whose height is a share of the viewport: at 1280×800, 1280×720 and 1024×768 a 2-line answer was clipped mid-line, and a 102-character sample answer was truncated even at 1080p. With letter-only Player tiles, the answer was then readable nowhere. | Row-count size table: viewport-height-scaled answer text, line count guaranteed to fit at the 20px floor, tighter tile padding, `min-w-0`; image options capped to the tile's inner height; 7–8-option region 50vh. (§7 table, Verification.) |
| R20 (review #4) | The Host meta line could not wrap and could run into the corner-card gutter at 1024–1279px. | Wrapping meta line with `whitespace-nowrap` label units. (§7.) |
