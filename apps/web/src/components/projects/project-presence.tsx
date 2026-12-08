import type { PresenceViewer } from '@/types/realtime';

interface Props {
  viewers: PresenceViewer[];
  viewerCount?: number;
}

const MAX_VISIBLE_VIEWERS = 3;

export function ProjectPresence({ viewers, viewerCount }: Props) {
  if (viewers.length === 0) return null;

  const displayed = viewers.slice(0, MAX_VISIBLE_VIEWERS);
  const total = Math.max(viewerCount ?? viewers.length, viewers.length);
  const extra = Math.max(total - displayed.length, 0);
  const names = displayed.map((viewer) => viewer.displayName).join(', ');
  const label = `Active project viewers: ${names}${extra > 0 ? ` and ${extra} more` : ''}. Live presence is approximate and is not project membership or assignment.`;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      title="Live presence is approximate and is not project membership or assignment."
      className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-line bg-surface-muted px-3 py-1.5 text-xs text-muted"
    >
      <span className="font-medium text-ink">Viewing now</span>
      <span className="truncate">
        {names}
        {extra > 0 ? ` +${extra}` : ''}
      </span>
    </div>
  );
}
