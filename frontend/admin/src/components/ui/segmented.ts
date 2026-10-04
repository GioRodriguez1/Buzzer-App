import { cn } from '../../lib/utils';

// Segmented control as class helpers, so the same look works on <button> and on Link/NavLink.
// ARIA is the caller's job: aria-pressed on state-switching buttons, aria-current on nav links.

export const segmentedTrack = 'inline-flex items-center gap-1 bg-surface-sunken rounded-md p-1';

export function segmentedOption(active: boolean): string {
  return cn(
    'inline-flex items-center justify-center h-8 px-3 rounded-sm text-sm font-medium',
    active ? 'bg-surface text-fg shadow-1' : 'text-fg-muted hover:text-fg'
  );
}
