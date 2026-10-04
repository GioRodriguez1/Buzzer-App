import { cn } from '../../lib/utils';

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        'w-full rounded-md border border-border-strong bg-surface text-fg placeholder:text-fg-muted px-4 h-14 text-xl',
        className
      )}
      {...props}
    />
  );
}
