import { cva } from 'class-variance-authority';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'bg-brand-strong text-white shadow-[0_10px_30px_-14px_rgba(124,58,237,0.9)] hover:brightness-110 active:brightness-95',
        secondary:
          'border border-line bg-elevated text-ink shadow-sm hover:border-line-strong hover:bg-surface-muted',
        ghost: 'text-muted hover:bg-surface-muted hover:text-ink',
        danger:
          'border border-danger/30 bg-danger/10 text-danger shadow-sm hover:bg-danger/20 hover:text-danger',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4',
        lg: 'h-11 px-5',
        icon: 'size-10',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);
