import { cn } from '../../lib/utils';

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'danger' | 'warning';
type BadgeSize = 'sm' | 'lg';

const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-sunken text-fg-secondary',
  primary: 'bg-primary-subtle text-link',
  success: 'bg-success-subtle text-success-fg',
  danger: 'bg-danger-subtle text-danger-fg',
  warning: 'bg-warning-subtle text-warning-fg',
};

const SIZES: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-eyebrow',
  lg: 'px-3 py-1 text-xl font-semibold',
};

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
}

export function Badge({ className, tone = 'neutral', size = 'sm', children, ...props }: BadgeProps) {
  return (
    <span className={cn('inline-flex items-center rounded-full', TONES[tone], SIZES[size], className)} {...props}>
      {children}
    </span>
  );
}
