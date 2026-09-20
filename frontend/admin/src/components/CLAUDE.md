# frontend/admin/src/components/

## Purpose

Shared, reusable UI building blocks for the Admin app. Everything lives in one subdirectory,
`ui/`: three small presentational components (button, card, text input) styled with Tailwind.
There are no admin-specific components here; the only in-file components in the admin app are
defined inside page files (e.g. `QuestionForm` in `../pages/QuestionEditorPage.tsx`).

## Contents

All files are in `ui/`.

| File | Exports | What it does |
|---|---|---|
| `ui/button.tsx` | `Button` | `<button>` wrapper. Props: `variant` (`default` \| `outline` \| `ghost` \| `destructive`, default `default`), `size` (`sm` \| `md` \| `lg`, default `md`), plus all native button props. Merges its base/variant/size classes with any `className` passed in. Disabled buttons get 50% opacity and no pointer events. |
| `ui/card.tsx` | `Card`, `CardHeader`, `CardContent` | Three `<div>` wrappers: a rounded, bordered, dark-slate container, and header/content sections with padding. Each accepts `className` and native div props. |
| `ui/input.tsx` | `Input` | `<input>` wrapper with dark-slate styling and an indigo focus ring. Accepts `className` and all native input props. |

## How it fits in

- **Styling helper:** all three import `cn` from `../../lib/utils` (`frontend/admin/src/lib/utils.ts`, `clsx` + `tailwind-merge`), so a caller's `className` overrides conflicting default Tailwind classes (pages rely on this, e.g. `className="w-24 text-sm"` or `h-8` on `Input`).
- **Consumers (grep of imports in `src/`):** all nine pages in `../pages/` import from here.
  - `Button`, `Input` and `Card`: all nine pages.
  - `CardHeader` and `CardContent`: all pages except `SessionsPage`, which imports only `Card`.
- **The components don't depend on each other**, nor on `api`, routing, or any page.
- **Not covered by these components:** the pages use plain HTML `<select>`, `<textarea>`, checkboxes and `<label>`s with inline Tailwind classes (for example in `GamesPage`, `RosterPage`, `UserDetailPage`, `QuestionEditorPage`). There is no `Select`, `Textarea`, `Checkbox`, modal or table component in this directory. The sidebar/layout (`AdminLayout`) is in `../App.tsx`, not here.

## Gotchas

- **Identical to the host's components.** `diff` of `button.tsx`, `card.tsx` and `input.tsx` against `frontend/host/src/components/ui/` shows no differences. They are copies, not a shared package, so a change here won't reach the Host or Player apps and vice versa. The player's copies differ from these (larger radii/padding). Admin has no `TimerBar`.
- **No `forwardRef`.** `Button` and `Input` are plain function components, so a caller cannot attach a ref through them by the usual `ref` prop under older React versions. I did not check the React version, so this may not apply. No admin page passes a ref to them (`GamesPage` and `RosterPage` use refs on native `<input type="file">` elements instead).
- **File-name case** is lowercase for all three files; imports must match exactly.
- The `variant`/`size` prop names and the `cn` helper resemble shadcn/ui, but nothing in the code says these came from it; treat it as a resemblance only.
