import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { TASK_PRIORITY_LABELS, TASK_PRIORITY_VARIANTS } from '@/components/tasks/task-priority';
import { dueDateStatusLabel, getDueDateStatus } from '@/lib/due-date';
import { useOptionalAuth } from '@/features/auth/auth-context';
import type { TaskBoardStatus, TaskListItem } from '@/types/task';

interface TaskBoardCardProps {
  task: TaskListItem;
  workspaceId: string;
  projectId: string;
  statuses: TaskBoardStatus[];
  canWrite: boolean;
  isPending: boolean;
  onStatusChange: (taskId: string, statusId: string) => void;
}

function formatDate(value: string | null): string {
  if (!value) return 'No due date';
  return value;
}

export function TaskBoardCard({
  task,
  workspaceId,
  projectId,
  statuses,
  canWrite,
  isPending,
  onStatusChange,
}: TaskBoardCardProps) {
  const auth = useOptionalAuth();
  const tz = auth?.user?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dueStatus = getDueDateStatus(task.dueDate, tz);
  const dueLabel = dueDateStatusLabel(dueStatus);
  const detailHref = `/app/projects/${projectId}/tasks/${task.id}?workspaceId=${encodeURIComponent(workspaceId)}`;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: { type: 'task', task, statusId: task.statusId },
    disabled: !canWrite || isPending,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        'rounded-lg border border-line bg-surface p-3 shadow-sm',
        isDragging ? 'opacity-50 ring-2 ring-brand/40' : '',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {canWrite ? (
            <button
              ref={setActivatorNodeRef}
              type="button"
              className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface-muted/40 text-muted transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              aria-label={`Drag task ${task.key}`}
              disabled={isPending}
              {...attributes}
              {...listeners}
              aria-describedby={`task-${task.id}-dnd-help`}
            >
              <GripVertical className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted">{task.key}</p>
            <Link
              to={detailHref}
              className="mt-1 block text-sm font-semibold text-ink underline-offset-4 hover:text-brand hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
            >
              {task.title}
            </Link>
          </div>
        </div>
        <Badge variant={TASK_PRIORITY_VARIANTS[task.priority]}>
          {TASK_PRIORITY_LABELS[task.priority]}
        </Badge>
      </div>
      <span id={`task-${task.id}-dnd-help`} className="sr-only">
        Press space or enter to start dragging. Use arrow keys to move, space or enter to drop, and
        escape to cancel.
      </span>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="text-muted">Assignee</dt>
          <dd className="mt-0.5 text-ink">{task.assignee?.displayName ?? 'Unassigned'}</dd>
        </div>
        <div>
          <dt className="text-muted">Due</dt>
          <dd className="mt-0.5 text-ink">
            {formatDate(task.dueDate)}
            {dueLabel ? (
              <span
                className={[
                  'ml-1 inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                  dueStatus === 'OVERDUE'
                    ? 'bg-red-100 text-red-700'
                    : dueStatus === 'DUE_TODAY'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-sky-100 text-sky-700',
                ].join(' ')}
              >
                {dueLabel}
              </span>
            ) : null}
          </dd>
        </div>
        {task.estimate !== null ? (
          <div>
            <dt className="text-muted">Estimate</dt>
            <dd className="mt-0.5 text-ink">{task.estimate}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Labels">
        {task.labels.length > 0 ? (
          task.labels.map((label) => (
            <Badge key={label.id} variant="neutral">
              {label.name}
            </Badge>
          ))
        ) : (
          <span className="text-xs text-muted">No labels</span>
        )}
      </div>

      {canWrite ? (
        <label className="mt-3 block">
          <span className="sr-only">Move {task.key} to status</span>
          <select
            className="flex h-9 w-full rounded-md border border-line bg-surface px-2 text-xs text-ink transition-[border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            value={task.statusId}
            disabled={isPending}
            aria-label={`Move ${task.key} to status`}
            onChange={(e) => {
              const next = e.target.value;
              if (next && next !== task.statusId) onStatusChange(task.id, next);
            }}
          >
            {statuses.map((status) => (
              <option key={status.id} value={status.id}>
                {status.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </li>
  );
}
