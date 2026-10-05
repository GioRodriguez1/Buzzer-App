import { cn } from '../../lib/utils';

// Segmented control as class helpers, so the same look works on <button> and on links.
// ARIA is the caller's job: aria-pressed on state-switching buttons, aria-current on nav links.

export const segmentedTrack = 'flex w-full gap-1 bg-surface-sunken rounded-full p-1';

export function segmentedOption(active: boolean): string {
  return cn(
    'flex-1 inline-flex items-center justify-center h-12 px-4 rounded-full text-base font-semibold',
    active ? 'bg-surface text-fg shadow-1' : 'text-fg-muted hover:text-fg'
  );
}
