import { cn } from '../../lib/utils';

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        'w-full rounded-sm border border-border-strong bg-surface text-fg placeholder:text-fg-muted px-3 py-2',
        className
      )}
      {...props}
    />
  );
}
