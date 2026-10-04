import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { subscribe, toggleTheme, getTheme } from '../../../../shared/theme/theme';
import { buttonClasses } from './button';
import { cn } from '../../lib/utils';

export function ThemeToggle() {
  const isDark = useSyncExternalStore(subscribe, getTheme) === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Dark theme"
      aria-pressed={isDark}
      className={cn(buttonClasses({ variant: 'ghost', size: 'md' }), 'h-10 w-10 p-0')}
    >
      {isDark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
    </button>
  );
}
