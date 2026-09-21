# frontend/player/src/components/

## Purpose

Shared, reusable UI building blocks for the Player app. Everything lives in one subdirectory,
`ui/`: small presentational components (button, card, text input, countdown bar) styled with
Tailwind. No game-specific components live here; those are inline in the page files (e.g.
`QuestionRow` in `../pages/game/GameOverPage.tsx`).

The four files mirror the Host app's `frontend/host/src/components/ui/` files by name and API, but
they are separate copies with different styling (see Gotchas).

## Contents

All files are in `ui/`.

| File | Exports | What it does |
|---|---|---|
| `ui/button.tsx` | `Button` | `<button>` wrapper. Props: `variant` (`default` \| `outline` \| `ghost` \| `destructive`, default `default`), `size` (`sm` \| `md` \| `lg`, default `md`), plus native button props. Includes `active:scale-95` press feedback and larger padding than the host version (touch-friendly). Disabled buttons get 50% opacity and no pointer events. |
| `ui/card.tsx` | `Card`, `CardHeader`, `CardContent` | Three `<div>` wrappers: rounded, bordered, dark-slate container plus padded header and content sections. Each accepts `className` and native div props. |
| `ui/input.tsx` | `Input` | `<input>` wrapper with dark-slate styling, `text-base`, and an indigo focus ring. Accepts `className` and native input props. |
| `ui/TimerBar.tsx` | `TimerBar` | Countdown display: a horizontal bar plus whole seconds remaining (rounded up, shown as `Ns`). Props: `totalSeconds` and optional `paused`. Starts full and counts down every 100ms from a stored end time. Bar is green above 60% remaining, yellow above 30%, red below. |

## How it fits in

- **Styling helper:** `button`, `card` and `input` import `cn` from `../../lib/utils` (`frontend/player/src/lib/utils.ts`, `clsx` + `tailwind-merge`), so a caller's `className` overrides conflicting default classes. `TimerBar` does not use `cn`.
- **Consumers (grep of imports in `src/`):**
  - `Button`: `JoinPage`, `NamePage`, `game/GameOverPage`
  - `Card`, `CardHeader`, `CardContent`: `JoinPage`, `NamePage`
  - `Input`: `JoinPage`, `NamePage`
  - `TimerBar`: `game/QuestionPage` only, which renders it in each of its four question-type layouts with `key={currentQuestion.questionId}`, `totalSeconds={currentQuestion.timeLimitSeconds}` and `paused={questionLocked}`.
- **Components don't depend on each other** and don't use the socket, `api`, or the game context. `TimerBar` gets everything via props.
- `LoginPage`, `FeedbackPage`, `LobbyPage` and `ResultsPage` use none of these components (they use plain elements).

## Gotchas

- **Player `TimerBar` has no `initialSeconds` prop.** The host copy accepts one, so its countdown can start partway through. The player copy always starts from `totalSeconds` when it mounts. A player who mounts `QuestionPage` late (for example, after a refresh) would see a full bar; nothing in this directory corrects for that. Whether that is intentional is unclear (already noted in `../pages/CLAUDE.md`).
- **`TimerBar` reads its props once.** The interval effect runs on mount only (its comment says the parent uses `key={questionId}` to remount per question). Changing `totalSeconds` after mount does not restart it; only `paused` changes are picked up. Callers must keep passing a `key`.
- **`TimerBar` is purely visual.** It calls nothing when it reaches 0, so it does not itself stop answering. `QuestionPage` locks input only via `submitted` or `questionLocked` from the game context, not from the timer.
- **Separate copy from the host, different styling.** From a diff of the two directories: player has larger radii (`rounded-xl`/`2xl` vs `lg`/`xl`) and padding, `active:scale-95` on `Button`, `text-base` on `Input`, and a smaller `TimerBar` (h-4 bar, `text-sm`) than the host (h-6 bar, `text-lg`). Component names, props (except `TimerBar`'s `initialSeconds`) and structure are otherwise the same. A change to one app's component will not reach the other.
- File-name case is inconsistent (`button.tsx`, `card.tsx`, `input.tsx` vs `TimerBar.tsx`); imports must match exactly.
- `Button` and `Input` are plain function components with no `forwardRef`; I did not check the React version, so I can't say whether refs can be passed to them.
