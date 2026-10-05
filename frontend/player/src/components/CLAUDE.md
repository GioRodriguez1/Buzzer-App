# frontend/player/src/components/

## Purpose

Shared, reusable UI building blocks for the Player app. Everything lives in one subdirectory,
`ui/`: small presentational components and class helpers (button, card, text input, segmented
control, theme toggle, countdown bar) styled with the T9 semantic token classes (see
`frontend/shared/theme/`). No game-specific components live here; those are inline in the page files (e.g.
`QuestionRow` in `../pages/game/GameOverPage.tsx`).

These files mirror the Host app's `frontend/host/src/components/ui/` files by name and API, but
they are separate copies with different styling (see Gotchas).

## Contents

All files are in `ui/`.

| File | Exports | What it does |
|---|---|---|
| `ui/button.tsx` | `Button`, `buttonClasses`, `ButtonVariant`, `ButtonSize` | Same structure as the host's (`Button` uses `buttonClasses({ variant, size })`; variants `primary` \| `secondary` \| `ghost` \| `destructive`, renamed from `default`/`outline` in T9) but pill-shaped (`rounded-full`) with `motion-safe:active:scale-95`. Sizes `md` (`h-12`, default) \| `lg` (`h-14`); **`sm` was removed** so every tap target is ≥48px. Links that look like buttons stay `<a>` and take `buttonClasses()` (NamePage's UW NetID link). |
| `ui/card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardContent` | `Card` is `rounded-xl border border-border bg-surface`, `elevated` adds `shadow-1`; `CardTitle` is an `<h2>` with `text-heading-3 text-fg`. |
| `ui/input.tsx` | `Input` | `<input>` with `rounded-md h-14 text-xl`, `border-border-strong bg-surface`. Focus comes from the global `:focus-visible` rule. Used for the room code, sign-in fields and the fill-in / numeric answers. |
| `ui/segmented.ts` | `segmentedTrack`, `segmentedOption(active)` | Class helpers for the NamePage mode toggle: full-width pill track, `h-12` options. Caller adds `aria-pressed`. |
| `ui/answerTiles.ts` | `ANSWER_TILE_COLORS`, `ANSWER_TILE_BASE`, `answerTileColor`, `answerLetter`, `TRUE_TILE`, `FALSE_TILE` | Answer-choice tile classes (T9 R6/R7): A blue `tile-2`, B green `tile-4`, C orange `tile-6`, D red `tile-1`, then purple, pink, teal, gold; letters only. **Byte-identical to the other app's copy** (Host ↔ Player; `diff` must stay empty) so both map letters to the same colours. Used by `../pages/game/QuestionPage.tsx`. |
| `ui/ThemeToggle.tsx` | `ThemeToggle` | Light/dark toggle: raw `<button>` with `buttonClasses({ variant: 'ghost', size: 'md' })` + `w-12 p-0` (48px circle), `aria-label="Dark theme"` + `aria-pressed`. Rendered by `../App.tsx` outside `/game/*` and inside the wrapper div by `../pages/game/GameLayout.tsx` on `/game/*`. |
| `ui/TimerBar.tsx` | `TimerBar` | Countdown display: a horizontal bar plus whole seconds remaining (rounded up, shown as `Ns`). Props: `totalSeconds` and optional `paused`. Starts full and counts down every 100ms from a stored end time. Fill is `success-solid` above 60% remaining, `warning-solid` above 30%, `danger-solid` below; label `text-body font-semibold`, bold + pulsing in the last 5s; `role="timer"`. |

## How it fits in

- **Styling helper:** the components import `cn` from `../../lib/utils` (`frontend/player/src/lib/utils.ts`, `clsx` + `tailwind-merge`), so a caller's `className` overrides conflicting default classes (`cn` knows the custom font sizes, so `className="h-14 text-heading-3"` on the Submit button keeps `text-on-primary`).
- **Consumers (grep of imports in `src/`):**
  - `Button`: `JoinPage`, `NamePage`, `LoginPage`, `game/GameLayout`, `game/QuestionPage`, `game/GameOverPage`
  - `Card`, `CardHeader`, `CardContent`: `JoinPage`, `NamePage`
  - `Input`: `JoinPage`, `NamePage`, `game/QuestionPage`
  - `TimerBar`: `game/QuestionPage` only, which renders it in each of its four question-type layouts with `key={currentQuestion.questionId}`, `totalSeconds={currentQuestion.timeLimitSeconds}` and `paused={questionLocked}`.
- **Components barely depend on each other** (only `ThemeToggle` imports `buttonClasses`) and don't use the socket, `api`, or the game context. `TimerBar` gets everything via props.
- `FeedbackPage`, `LobbyPage` and `ResultsPage` use none of these components (they use plain elements).

## Gotchas

- **Player `TimerBar` has no `initialSeconds` prop.** The host copy accepts one, so its countdown can start partway through. The player copy always starts from `totalSeconds` when it mounts. A player who mounts `QuestionPage` late (for example, after a refresh) would see a full bar; nothing in this directory corrects for that. Whether that is intentional is unclear (already noted in `../pages/CLAUDE.md`).
- **`TimerBar` reads its props once.** The interval effect runs on mount only (its comment says the parent uses `key={questionId}` to remount per question). Changing `totalSeconds` after mount does not restart it; only `paused` changes are picked up. Callers must keep passing a `key`.
- **`TimerBar` is purely visual.** It calls nothing when it reaches 0, so it does not itself stop answering. `QuestionPage` locks input only via `submitted` or `questionLocked` from the game context, not from the timer.
- **Separate copy from the host, different styling.** Player has pill buttons and larger tap targets (no Button `sm`), a taller `Input`, `rounded-xl` cards, a full-width segmented track, a 48px toggle, and a smaller `TimerBar` (h-4 bar, `text-body`) than the host (h-6 bar, `text-heading-3`). Player has no `Select`, `Textarea` or `Badge`. A change to one app's component will not reach the other.
- **No raw palette classes or colour literals** (`bg-slate-800`, `#fff`, `dark:`, `focus:ring-*`, `outline-none`): they generate nothing now and `npm run check:ui` rejects them. Never build a class name from pieces.
- **Player `BASE` has both `transition-colors` and `transition-transform`;** tailwind-merge keeps only the later one, so buttons get no colour fade on hover. Harmless, but don't expect a colour transition.
- File-name case is inconsistent (`button.tsx`, `segmented.ts`, … vs `TimerBar.tsx`, `ThemeToggle.tsx`); imports must match exactly.
- `Button` and `Input` are plain function components with no `forwardRef`; I did not check the React version, so I can't say whether refs can be passed to them.
