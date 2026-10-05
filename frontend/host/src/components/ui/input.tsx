import { cn } from '../../lib/utils';

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        'w-full rounded-sm border border-border-strong bg-surface text-fg placeholder:text-fg-muted px-3 h-10',
        className
      )}
      {...props}
    />
  );
}
