import { Link } from 'react-router';
import { cn } from '@/lib/cn';

interface BrandProps {
  className?: string;
  showName?: boolean;
}

export function Brand({ className, showName = true }: BrandProps) {
  return (
    <Link
      to="/"
      aria-label="TaskForge home"
      className={cn('inline-flex items-center gap-2.5 rounded-md', className)}
    >
      <span className="grid size-9 place-items-center rounded-lg bg-gradient-to-br from-brand to-brand-strong text-sm font-bold tracking-tight text-white shadow-[0_8px_24px_-10px_rgba(124,58,237,0.9)] ring-1 ring-white/10">
        TF
      </span>
      {showName ? (
        <span className="text-base font-semibold tracking-tight text-ink">TaskForge</span>
      ) : null}
    </Link>
  );
}
