import { cn } from '../../lib/utils';

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

export function Select({ className, children, ...props }: SelectProps) {
  return (
    <select
      className={cn('w-full rounded-sm border border-border-strong bg-surface text-fg px-3 h-10', className)}
      {...props}
    >
      {children}
    </select>
  );
}
