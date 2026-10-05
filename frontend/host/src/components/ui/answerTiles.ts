// Answer-choice tiles, shared by Host and Player: keep the two copies byte-identical
// (host/ and player/src/components/ui/answerTiles.ts). The answer choices are the one strongly
// coloured element in the neutral theme. Complete literal class strings only: Tailwind never
// generates a class built from pieces. Spec: docs/plans/t9-ui-theming.md §8 (R6, R7).

/** A blue, B green, C orange, D red, then E purple, F pink, G teal, H gold; repeats after H. */
export const ANSWER_TILE_COLORS = [
  'bg-tile-2 text-on-tile-2',
  'bg-tile-4 text-on-tile-4',
  'bg-tile-6 text-on-tile-6',
  'bg-tile-1 text-on-tile-1',
  'bg-tile-5 text-on-tile-5',
  'bg-tile-7 text-on-tile-7',
  'bg-tile-8 text-on-tile-8',
  'bg-tile-3 text-on-tile-3',
] as const;

export const ANSWER_TILE_BASE = 'rounded-xl border-t-2 border-tile-edge/30 shadow-1 font-semibold min-w-0 break-words';

export const TRUE_TILE = 'bg-tile-4 text-on-tile-4';
export const FALSE_TILE = 'bg-tile-1 text-on-tile-1';

export function answerTileColor(index: number): string {
  return ANSWER_TILE_COLORS[index % ANSWER_TILE_COLORS.length];
}

/** A, B, C, … for option index 0, 1, 2, … (presentation only; answers are sent by index). */
export function answerLetter(index: number): string {
  return String.fromCharCode(65 + index);
}
