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
      <img
        src="/taskforge-logo.png"
        alt=""
        aria-hidden="true"
        className="size-9 rounded-lg object-contain ring-1 ring-white/10"
      />
      {showName ? (
        <span className="text-base font-semibold tracking-tight text-ink">TaskForge</span>
      ) : null}
    </Link>
  );
}
