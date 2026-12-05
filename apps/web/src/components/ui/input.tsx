import { forwardRef, type ComponentProps } from 'react';
import { cn } from '@/lib/cn';

export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(function Input(
  { className, type = 'text', ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.02)] transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70 aria-[invalid=true]:border-danger',
        className,
      )}
      {...props}
    />
  );
});
