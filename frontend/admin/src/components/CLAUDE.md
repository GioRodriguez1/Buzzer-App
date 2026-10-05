# frontend/admin/src/components/

## Purpose

Shared, reusable UI building blocks for the Admin app. Everything lives in one subdirectory,
`ui/`: small presentational components and class helpers (button, card, inputs, badge, segmented
control, theme toggle) styled with the T9 semantic token classes (see `frontend/shared/theme/`).
There are no admin-specific components here; the only in-file components in the admin app are
defined inside page files (e.g. `QuestionForm` in `../pages/QuestionEditorPage.tsx`).

## Contents

All files are in `ui/`.

| File | Exports | What it does |
|---|---|---|
| `ui/button.tsx` | `Button`, `buttonClasses`, `ButtonVariant`, `ButtonSize` | `buttonClasses({ variant, size })` returns the button class string (defaults `primary` / `md`); `Button` is a `<button>` that uses it and adds nothing of its own. Variants `primary` \| `secondary` \| `ghost` \| `destructive` (T9 renamed `default`→`primary`, `outline`→`secondary`). Sizes `sm` \| `md` \| `lg` \| `xl` (`xl` exists only because the file is byte-identical to the Host's). Disabled (`:disabled` or `aria-disabled`) uses `surface-sunken` / `fg-disabled` colours, not opacity. **Links that must look like buttons stay `<a>` and take `buttonClasses()`**; never wrap navigation in a `<button>`. |
| `ui/card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardContent` | `Card` is `rounded-lg border border-border bg-surface`, no shadow unless `elevated` (adds `shadow-1`). `CardTitle` is an `<h2>` with `text-heading-3 text-fg`. Each accepts `className` and native props. |
| `ui/input.tsx` | `Input` | `<input>` with `rounded-sm border-border-strong bg-surface h-10`. No focus classes: the global `:focus-visible` rule in `shared/theme/tokens.css` draws the outline. |
| `ui/select.tsx` | `Select` | Native `<select>` with the same classes as `Input` (T9). |
| `ui/textarea.tsx` | `Textarea` | Native `<textarea>`, same classes as `Input` but `py-2` and no fixed height (T9). |
| `ui/badge.tsx` | `Badge`, `BadgeTone` | `<span>` pill. `tone` `neutral` (default) \| `primary` \| `success` \| `danger` \| `warning`; `size` `sm` (default, `text-eyebrow`) \| `lg` (`text-xl`, used by the Host stage only). Session status → tone: LOBBY neutral, IN_PROGRESS success, COMPLETED primary, ABANDONED danger. |
| `ui/segmented.ts` | `segmentedTrack`, `segmentedOption(active)` | Class helpers (not a component) for two-or-more-option toggles, usable on `<button>` and `Link`/`NavLink`. ARIA is the caller's job: `aria-pressed` on state buttons, `aria-current="page"` on nav links. |
| `ui/ThemeToggle.tsx` | `ThemeToggle` | Light/dark toggle: a raw `<button>` styled with `buttonClasses({ variant: 'ghost', size: 'md' })` + `h-10 w-10 p-0`, `aria-label="Dark theme"` + `aria-pressed`, Moon/Sun icon. Reads state with `useSyncExternalStore` from `frontend/shared/theme/theme.ts`. Renders only the button; callers position it. |

## How it fits in

- **Styling helper:** the components import `cn` from `../../lib/utils` (`frontend/admin/src/lib/utils.ts`, `clsx` + `tailwind-merge`), so a caller's `className` overrides conflicting default Tailwind classes (pages rely on this, e.g. `className="w-24 text-sm"` or `h-8` on `Input`).
- **Consumers (grep of imports in `src/`):** all nine pages in `../pages/` import from here.
  - `Button`, `Input` and `Card`: all nine pages; `CardTitle`: `UserDetailPage`.
  - `Select`/`Textarea`: `GamesPage`, `RosterPage`, `UserDetailPage`, `QuestionEditorPage`; `Badge`: `SessionsPage`, `UsersPage`, `UserDetailPage`, `RosterPage`, `QuestionEditorPage`; `segmented`: `SessionsPage`, `UserDetailPage`, `QuestionEditorPage`.
  - `ThemeToggle`: `../App.tsx` (sidebar footer) and `LoginPage` (fixed top-right).
- **The components barely depend on each other** (only `ThemeToggle` imports `buttonClasses`), and not on `api`, routing, or any page.
- **Not covered by these components:** checkboxes (native, `accent-primary`), `<label>`s, file inputs (pages add the themed `file:` classes) and tables (RosterPage styles its own `<table>`). There is no `Checkbox`, modal or table component in this directory. The sidebar/layout (`AdminLayout`) is in `../App.tsx`, not here.

## Gotchas

- **Byte-identical to the host's components.** `button.tsx`, `card.tsx`, `input.tsx`, `select.tsx`, `textarea.tsx`, `badge.tsx`, `segmented.ts` and `ThemeToggle.tsx` must `diff` empty against `frontend/host/src/components/ui/`. They are copies, not a shared package (only the dependency-free theme files live in `frontend/shared/theme/`), so edit both. The player's copies differ (pill radius, ≥48px sizes, no `sm`). Admin has no `TimerBar`.
- **No raw palette classes or colour literals** (`bg-slate-800`, `#fff`, `dark:`, `focus:ring-*`, `outline-none`): they generate nothing now and `npm run check:ui` rejects them. Never build a class name from pieces; pick among complete literal strings.
- **No `forwardRef`.** `Button` and `Input` are plain function components, so a caller cannot attach a ref through them by the usual `ref` prop under older React versions. I did not check the React version, so this may not apply. No admin page passes a ref to them (`GamesPage` and `RosterPage` use refs on native `<input type="file">` elements instead).
- **File-name case** is lowercase except `ThemeToggle.tsx`; imports must match exactly.
- The `variant`/`size` prop names and the `cn` helper resemble shadcn/ui, but nothing in the code says these came from it; treat it as a resemblance only.
