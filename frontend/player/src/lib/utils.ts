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

/** Returns true if the token is missing, malformed, or past its exp claim. */
export function isTokenExpired(token: string | null): boolean {
  if (!token) return true;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Date.now() / 1000 >= (payload.exp ?? 0);
  } catch {
    return true;
  }
}
