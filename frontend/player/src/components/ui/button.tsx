import { cn } from '../../lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
// No `sm`: every Player tap target is at least 48px tall.
export type ButtonSize = 'md' | 'lg';

// Complete literal class strings only: Tailwind never generates a class built from pieces.
const BASE =
  'inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:bg-surface-sunken disabled:text-fg-disabled disabled:pointer-events-none aria-disabled:bg-surface-sunken aria-disabled:text-fg-disabled aria-disabled:pointer-events-none motion-safe:active:scale-95 transition-transform';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'bg-surface text-fg border border-border-strong hover:bg-surface-sunken',
  ghost: 'text-fg-secondary hover:bg-surface-sunken hover:text-fg',
  destructive: 'bg-danger-solid text-on-danger hover:opacity-90',
};

const SIZES: Record<ButtonSize, string> = {
  md: 'h-12 px-5 text-base',
  lg: 'h-14 px-6 text-lg',
};

/** Button styling as a class string, so links that look like buttons stay `<a>` elements. */
export function buttonClasses({ variant = 'primary', size = 'md' }: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  return cn(BASE, VARIANTS[variant], SIZES[size]);
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonClasses({ variant, size }), className)} {...props} />;
}
