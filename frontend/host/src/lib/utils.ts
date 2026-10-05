import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The font-size list must match the custom fontSize keys in
// frontend/shared/theme/tailwind-preset.ts, or cn() drops colour classes.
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
