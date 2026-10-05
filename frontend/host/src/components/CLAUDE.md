# frontend/host/src/components/

## Purpose

Shared, reusable UI building blocks for the Host app. Everything currently lives in one
subdirectory, `ui/`: small, presentational components and class helpers (button, card, inputs,
badge, segmented control, theme toggle, countdown bar) styled with the T9 semantic token classes
(`bg-surface`, `text-fg-muted`, …; see `frontend/shared/theme/`). There are no feature-specific or game-specific components here;
those are defined inline inside the page files (e.g. `WordCloud` in `../pages/game/ResultsPage.tsx`).

## Contents

All files are in `ui/`.

| File | Exports | What it does |
|---|---|---|
| `ui/button.tsx` | `Button`, `buttonClasses`, `ButtonVariant`, `ButtonSize` | `buttonClasses({ variant, size })` returns the button class string (defaults `primary` / `md`); `Button` is a `<button>` that uses it and adds nothing of its own. Variants `primary` \| `secondary` \| `ghost` \| `destructive` (T9 renamed `default`→`primary`, `outline`→`secondary`). Sizes `sm` \| `md` \| `lg` \| `xl` (`xl` = `h-14 px-8 text-xl`, Host game routes only). Disabled (`:disabled` or `aria-disabled`) uses `surface-sunken` / `fg-disabled` colours, not opacity. **Links that must look like buttons stay `<a>` and take `buttonClasses()`**; never wrap navigation in a `<button>`. |
| `ui/card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardContent` | `Card` is `rounded-lg border border-border bg-surface`, no shadow unless `elevated` (adds `shadow-1`). `CardTitle` is an `<h2>` with `text-heading-3 text-fg`. Each accepts `className` and native props. |
| `ui/input.tsx` | `Input` | `<input>` with `rounded-sm border-border-strong bg-surface h-10`. No focus classes: the global `:focus-visible` rule in `shared/theme/tokens.css` draws the outline. |
| `ui/select.tsx` | `Select` | Native `<select>` with the same classes as `Input` (T9). |
| `ui/textarea.tsx` | `Textarea` | Native `<textarea>`, same classes as `Input` but `py-2` and no fixed height (T9). |
| `ui/badge.tsx` | `Badge`, `BadgeTone` | `<span>` pill. `tone` `neutral` (default) \| `primary` \| `success` \| `danger` \| `warning`; `size` `sm` (default, `text-eyebrow`) \| `lg` (`text-xl`, Host game routes only). Session status → tone: LOBBY neutral, IN_PROGRESS success, COMPLETED primary, ABANDONED danger. |
| `ui/segmented.ts` | `segmentedTrack`, `segmentedOption(active)` | Class helpers (not a component) for two-or-more-option toggles, usable on `<button>` and `Link`/`NavLink`. ARIA is the caller's job: `aria-pressed` on state buttons, `aria-current="page"` on nav links. |
| `ui/answerTiles.ts` | `ANSWER_TILE_COLORS`, `ANSWER_TILE_BASE`, `answerTileColor`, `answerLetter`, `TRUE_TILE`, `FALSE_TILE` | Answer-choice tile classes (T9 R6/R7): A blue `tile-2`, B green `tile-4`, C orange `tile-6`, D red `tile-1`, then purple, pink, teal, gold; letters only. **Byte-identical to the other app's copy** (Host ↔ Player; `diff` must stay empty) so both map letters to the same colours. Used by `../pages/game/QuestionPage.tsx`. |
| `ui/ThemeToggle.tsx` | `ThemeToggle` | Light/dark toggle: a raw `<button>` styled with `buttonClasses({ variant: 'ghost', size: 'md' })` + `h-10 w-10 p-0`, `aria-label="Dark theme"` + `aria-pressed`, Moon/Sun icon. Reads state with `useSyncExternalStore` from `frontend/shared/theme/theme.ts`. Renders only the button; callers position it. |
| `ui/TimerBar.tsx` | `TimerBar` | Countdown display: a horizontal bar plus whole seconds remaining (rounded up, shown as `Ns`). Props: `totalSeconds`, optional `initialSeconds` (start point; defaults to `totalSeconds`), optional `paused`. Updates every 100ms from a stored end time. Fill is `success-solid` above 60% remaining, `warning-solid` above 30%, `danger-solid` below; the seconds label is `text-heading-3` and goes bold + `motion-safe:animate-pulse` in the last 5s. `role="timer"` with an `aria-label`. |

## How it fits in

- **Styling helper:** the components import `cn` from `../../lib/utils` (`frontend/host/src/lib/utils.ts`, which combines `clsx` and `tailwind-merge`). Because of that merge, a `className` passed by a caller overrides conflicting default Tailwind classes. `cn` is configured (`extendTailwindMerge`) to know the custom font sizes and shadows, so `text-heading-3` no longer deletes a colour class.
- **Consumers (found by grep of imports in `src/`):**
  - `Button`: every paper page and every `game/` page; `buttonClasses`: `LoginPage` (the UW NetID `<a>`)
  - `Card*`: `HomePage`, `LoginPage`, `GamesPage`, `QuestionEditorPage`, `RosterPage`
  - `Input`, `Select`, `Textarea`: the paper pages; `Badge`: `HomePage`, `QuestionEditorPage`, `RosterPage`, `game/QuestionPage`, `game/GameOverPage`; `segmented`: `HomePage` (nav pills, `aria-current`), `QuestionEditorPage` (Text/Image)
  - `ThemeToggle`: `../App.tsx` (`PaperThemeToggle`, paper routes) and `../pages/game/GameLayout.tsx` (game routes)
  - `TimerBar`: `QuestionPage` only
- **Components barely depend on each other.** Only `ThemeToggle` imports `buttonClasses` from `button.tsx`. They also don't use the socket, `api`, or the game context; `TimerBar` receives everything through props.
- `TimerBar` interacts with `QuestionPage` this way: the page passes `key={currentQuestion.questionId}`, `totalSeconds`, `initialSeconds` (computed in the page from `startedAt` or the locked remaining seconds), and `paused={questionLocked}`.

## Gotchas

- **`TimerBar` reads its props once.** The interval effect has an empty dependency list ("runs once on mount"), and its own comment says the parent uses `key={questionId}` to remount per question. So changing `initialSeconds` or `totalSeconds` on an already-mounted `TimerBar` has no effect on the countdown; only `paused` changes are picked up after mount. Any new caller must use a `key` the same way.
- **`TimerBar` is purely visual and client-side.** It does not call anything when it reaches 0. Which component or server event ends the answer phase is not decided here (`QuestionPage` uses `answerPhaseEnded` from `useGame()`).
- `TimerBar`'s initial effect sets `endTimeRef` on mount from `startFrom`. When `paused` is true, the interval keeps moving the end time forward, so the bar holds at the last value until resumed. I read this from the code but have not run it.
- **Byte-identical to Admin's copies:** `button.tsx`, `card.tsx`, `input.tsx`, `select.tsx`, `textarea.tsx`, `badge.tsx`, `segmented.ts`, `ThemeToggle.tsx` (and `../lib/utils.ts`). Edit both apps together and `diff` them.
- **No raw palette classes or colour literals** (`bg-slate-800`, `#fff`, `dark:`, `focus:ring-*`, `outline-none`): Tailwind's palette is replaced by tokens, so they generate nothing; `npm run check:ui` rejects them. Never build a class name from pieces (`` `bg-tile-${n}` ``); pick among complete literal strings.
- `Button` and `Input` have no `ref` forwarding (plain function components, no `forwardRef`), so a caller cannot attach a ref to the underlying element through them. (React version not checked; in React 19 `ref` can be passed as a prop, but these components spread `...props` only through their own typed props; not verified.)
- The file names are inconsistent in case (lowercase `button.tsx`, `segmented.ts`, … vs PascalCase `TimerBar.tsx`, `ThemeToggle.tsx`). Import paths must match exactly.
- The `ui/` layout and API (`variant`/`size`, `cn`) resemble shadcn/ui, but nothing in the code says these came from it, so treat that only as a resemblance.
