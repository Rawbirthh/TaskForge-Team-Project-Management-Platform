import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import { TASK_PRIORITY_LABELS, TASK_PRIORITY_VARIANTS } from '@/components/tasks/task-priority';
import { dueDateStatusLabel, getDueDateStatus } from '@/lib/due-date';
import { useOptionalAuth } from '@/features/auth/auth-context';
import type { TaskListItem } from '@/types/task';

interface TaskMetaSummaryProps {
  task: TaskListItem;
  className?: string;
}

/**
 * Presentational metadata view shared with later list/board cards (F16/F17).
 * Everything comes from the task DTO, so rendering it needs no extra requests.
 */
export function TaskMetaSummary({ task, className }: TaskMetaSummaryProps) {
  const auth = useOptionalAuth();
  const tz = auth?.user?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dueStatus = getDueDateStatus(task.dueDate, tz);
  const dueLabel = dueDateStatusLabel(dueStatus);
  return (
    <dl className={cn('grid gap-4 sm:grid-cols-3', className)}>
      <div>
        <dt className="text-xs font-medium text-muted">Assignee</dt>
        <dd className="text-sm text-ink">{task.assignee?.displayName ?? 'Unassigned'}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted">Priority</dt>
        <dd className="text-sm text-ink">
          <Badge variant={TASK_PRIORITY_VARIANTS[task.priority]}>
            {TASK_PRIORITY_LABELS[task.priority]}
          </Badge>
        </dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted">Estimate</dt>
        <dd className="text-sm text-ink">
          {task.estimate === null ? '—' : `${task.estimate} story points`}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted">Start date</dt>
        <dd className="text-sm text-ink">{task.startDate ?? '—'}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted">Due date</dt>
        <dd className="text-sm text-ink">
          {task.dueDate ?? '—'}
          {dueLabel ? (
            <span
              className={cn(
                'ml-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium',
                dueStatus === 'OVERDUE' && 'bg-red-100 text-red-700',
                dueStatus === 'DUE_TODAY' && 'bg-amber-100 text-amber-800',
                dueStatus === 'UPCOMING' && 'bg-sky-100 text-sky-700',
              )}
            >
              {dueLabel}
            </span>
          ) : null}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted">Labels</dt>
        <dd className="flex flex-wrap gap-1 text-sm text-ink">
          {task.labels.length === 0 ? (
            <span>—</span>
          ) : (
            task.labels.map((label) => (
              <Badge key={label.id} variant="neutral">
                <span
                  className="inline-block size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: label.color ?? '#94a3b8' }}
                  aria-hidden="true"
                />
                {label.name}
              </Badge>
            ))
          )}
        </dd>
      </div>
    </dl>
  );
}
