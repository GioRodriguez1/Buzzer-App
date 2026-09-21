# frontend/host/src/components/

## Purpose

Shared, reusable UI building blocks for the Host app. Everything currently lives in one
subdirectory, `ui/`: small, presentational components (button, card, text input, countdown bar)
styled with Tailwind classes. There are no feature-specific or game-specific components here;
those are defined inline inside the page files (e.g. `WordCloud` in `../pages/game/ResultsPage.tsx`).

## Contents

All files are in `ui/`.

| File | Exports | What it does |
|---|---|---|
| `ui/button.tsx` | `Button` | `<button>` wrapper. Props: `variant` (`default` \| `outline` \| `ghost` \| `destructive`, default `default`), `size` (`sm` \| `md` \| `lg`, default `md`), plus all native button props. Merges its base/variant/size classes with any `className` passed in. Disabled buttons get 50% opacity and no pointer events. |
| `ui/card.tsx` | `Card`, `CardHeader`, `CardContent` | Three `<div>` wrappers: a rounded, bordered, dark-slate container, and header/content sections with padding. Each accepts `className` and native div props. |
| `ui/input.tsx` | `Input` | `<input>` wrapper with the app's dark-slate styling and indigo focus ring. Accepts `className` and all native input props. |
| `ui/TimerBar.tsx` | `TimerBar` | Countdown display: a horizontal bar plus whole seconds remaining (rounded up, shown as `Ns`). Props: `totalSeconds`, optional `initialSeconds` (start point; defaults to `totalSeconds`), optional `paused`. Updates every 100ms from a stored end time. Bar is green above 60% remaining, yellow above 30%, red below that. |

## How it fits in

- **Styling helper:** `button`, `card` and `input` all import `cn` from `../../lib/utils` (`frontend/host/src/lib/utils.ts`, which combines `clsx` and `tailwind-merge`). Because of that merge, a `className` passed by a caller overrides conflicting default Tailwind classes. `TimerBar` does not use `cn`.
- **Consumers (found by grep of imports in `src/`):**
  - `Button`: `HomePage`, `LoginPage`, `LobbyPage`, `QuestionPage`, `ResultsPage`, `GameOverPage`
  - `Card`, `CardHeader`, `CardContent`: `HomePage`, `LoginPage`
  - `Input`: `LoginPage`
  - `TimerBar`: `QuestionPage` only
- **Components do not depend on each other.** Each file is independent. They also don't use the socket, `api`, or the game context; `TimerBar` receives everything through props.
- `TimerBar` interacts with `QuestionPage` this way: the page passes `key={currentQuestion.questionId}`, `totalSeconds`, `initialSeconds` (computed in the page from `startedAt` or the locked remaining seconds), and `paused={questionLocked}`.

## Gotchas

- **`TimerBar` reads its props once.** The interval effect has an empty dependency list ("runs once on mount"), and its own comment says the parent uses `key={questionId}` to remount per question. So changing `initialSeconds` or `totalSeconds` on an already-mounted `TimerBar` has no effect on the countdown; only `paused` changes are picked up after mount. Any new caller must use a `key` the same way.
- **`TimerBar` is purely visual and client-side.** It does not call anything when it reaches 0. Which component or server event ends the answer phase is not decided here (`QuestionPage` uses `answerPhaseEnded` from `useGame()`).
- `TimerBar`'s initial effect sets `endTimeRef` on mount from `startFrom`. When `paused` is true, the interval keeps moving the end time forward, so the bar holds at the last value until resumed. I read this from the code but have not run it.
- `Button` and `Input` have no `ref` forwarding (plain function components, no `forwardRef`), so a caller cannot attach a ref to the underlying element through them. (React version not checked; in React 19 `ref` can be passed as a prop, but these components spread `...props` only through their own typed props; not verified.)
- The file names are inconsistent in case (`button.tsx`, `card.tsx`, `input.tsx` lowercase vs `TimerBar.tsx` PascalCase). Import paths must match exactly.
- The `ui/` layout and API (`variant`/`size`, `cn`) resemble shadcn/ui, but nothing in the code says these came from it, so treat that only as a resemblance.
