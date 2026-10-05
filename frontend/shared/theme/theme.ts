// Theme state (T9): reads, sets and subscribes to the light/dark theme.
// Pure DOM, no imports. The inline bootstrap in each app's index.html uses the
// same storage key and resolution logic; keep the two in sync.
//
// "Resolved" theme = what storage or the OS says. "Applied" theme = what
// <html data-theme> currently is. The toggle always flips the applied theme.

type Theme = 'light' | 'dark';

const STORAGE_KEY = 'buzzer-theme';
const listeners = new Set<(t: Theme) => void>();
let chosenThisPage = false;

function isTheme(v: unknown): v is Theme {
  return v === 'light' || v === 'dark';
}

function readStored(): Theme | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isTheme(v) ? v : null;
  } catch {
    return null;
  }
}

function hasStoredTheme(): boolean {
  return readStored() !== null;
}

function prefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function resolveTheme(): Theme {
  return readStored() ?? (prefersDark() ? 'dark' : 'light');
}

function applyTheme(t: Theme): void {
  if (document.documentElement.dataset.theme === t) return;
  document.documentElement.dataset.theme = t;
  listeners.forEach((fn) => fn(t));
}

/** The applied theme: what <html data-theme> currently paints. */
export function getTheme(): Theme {
  const applied = document.documentElement.dataset.theme;
  return isTheme(applied) ? applied : resolveTheme();
}

/** Manual choice. Only the toggle calls this; it is the only storage writer. */
export function setTheme(t: Theme): void {
  chosenThisPage = true;
  try {
    localStorage.setItem(STORAGE_KEY, t);
  } catch {
    // Storage blocked: the choice lasts until reload.
  }
  applyTheme(t);
}

export function toggleTheme(): void {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

export function subscribe(fn: (t: Theme) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Module init: make sure what is painted matches what getTheme() reports,
// even if the inline bootstrap did not run. Does not write storage.
if (!isTheme(document.documentElement.dataset.theme)) {
  applyTheme(resolveTheme());
}

try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!hasStoredTheme() && !chosenThisPage) applyTheme(resolveTheme());
  });
} catch {
  // matchMedia unavailable: nothing to follow.
}

window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY || e.key === null) applyTheme(resolveTheme());
});
