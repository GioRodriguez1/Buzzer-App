import { cn } from '../../lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

// Complete literal class strings only: Tailwind never generates a class built from pieces.
const BASE =
  'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:bg-surface-sunken disabled:text-fg-disabled disabled:pointer-events-none aria-disabled:bg-surface-sunken aria-disabled:text-fg-disabled aria-disabled:pointer-events-none';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'bg-surface text-fg border border-border-strong hover:bg-surface-sunken',
  ghost: 'text-fg-secondary hover:bg-surface-sunken hover:text-fg',
  destructive: 'bg-danger-solid text-on-danger hover:opacity-90',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4',
  lg: 'h-12 px-6 text-lg',
  xl: 'h-14 px-8 text-xl',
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
