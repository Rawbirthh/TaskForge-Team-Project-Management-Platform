import { Link } from 'react-router';
import { TASK_PRIORITY_LABELS, TASK_PRIORITY_VARIANTS } from '@/components/tasks/task-priority';
import { Badge } from '@/components/ui/badge';
import { dueDateStatusLabel, getDueDateStatus } from '@/lib/due-date';
import { useOptionalAuth } from '@/features/auth/auth-context';
import type { TaskListItem, TaskListDirection, TaskListSort } from '@/types/task';

interface SortableHeaderProps {
  field: TaskListSort;
  label: string;
  sort: TaskListSort;
  direction: TaskListDirection;
  onSort: (field: TaskListSort) => void;
}

function SortableHeader({ field, label, sort, direction, onSort }: SortableHeaderProps) {
  const active = sort === field;
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}
      className="px-3 py-2"
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="inline-flex items-center gap-1 font-semibold tracking-wide uppercase underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {label}
        <span aria-hidden="true" className="text-[0.65rem]">
          {active ? (direction === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

interface TaskListTableProps {
  items: TaskListItem[];
  workspaceId: string;
  projectId: string;
  sort: TaskListSort;
  direction: TaskListDirection;
  onSort: (field: TaskListSort) => void;
}

export function TaskListTable({
  items,
  workspaceId,
  projectId,
  sort,
  direction,
  onSort,
}: TaskListTableProps) {
  const auth = useOptionalAuth();
  const tz = auth?.user?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] text-left text-sm">
        <caption className="sr-only">Tasks in this project</caption>
        <thead className="text-xs text-muted">
          <tr>
            <SortableHeader
              field="key"
              label="Key"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <th scope="col" className="px-3 py-2">
              Title
            </th>
            <th scope="col" className="px-3 py-2">
              Status
            </th>
            <th scope="col" className="px-3 py-2">
              Assignee
            </th>
            <SortableHeader
              field="priority"
              label="Priority"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <th scope="col" className="px-3 py-2">
              Labels
            </th>
            <SortableHeader
              field="dueDate"
              label="Due"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
            <SortableHeader
              field="updatedAt"
              label="Updated"
              sort={sort}
              direction={direction}
              onSort={onSort}
            />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((task) => (
            <tr key={task.id} className="align-top hover:bg-surface-muted/60">
              <td className="px-3 py-3 font-mono text-xs text-muted">{task.key}</td>
              <td className="px-3 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/app/projects/${projectId}/tasks/${task.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                    className="font-medium text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    {task.title}
                  </Link>
                  {task.archivedAt !== null ? <Badge variant="warning">Archived</Badge> : null}
                </div>
              </td>
              <td className="px-3 py-3">
                <span className="inline-flex items-center gap-1.5 text-ink">
                  <span
                    className="inline-block size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: task.status.color ?? '#94a3b8' }}
                    aria-hidden="true"
                  />
                  {task.status.name}
                </span>
              </td>
              <td className="px-3 py-3 text-muted">{task.assignee?.displayName ?? 'Unassigned'}</td>
              <td className="px-3 py-3">
                <Badge variant={TASK_PRIORITY_VARIANTS[task.priority]}>
                  {TASK_PRIORITY_LABELS[task.priority]}
                </Badge>
              </td>
              <td className="px-3 py-3">
                {task.labels.length === 0 ? (
                  <span className="text-muted">—</span>
                ) : (
                  <span className="flex flex-wrap gap-1">
                    {task.labels.map((label) => (
                      <Badge key={label.id} variant="neutral">
                        <span
                          className="inline-block size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: label.color ?? '#94a3b8' }}
                          aria-hidden="true"
                        />
                        {label.name}
                      </Badge>
                    ))}
                  </span>
                )}
              </td>
              <td className="px-3 py-3 text-muted">
                {task.dueDate ?? '—'}
                {(() => {
                  const status = getDueDateStatus(task.dueDate, tz);
                  const label = dueDateStatusLabel(status);
                  if (!label) return null;
                  return (
                    <span
                      className={[
                        'ml-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium',
                        status === 'OVERDUE'
                          ? 'bg-red-100 text-red-700'
                          : status === 'DUE_TODAY'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-sky-100 text-sky-700',
                      ].join(' ')}
                    >
                      {label}
                    </span>
                  );
                })()}
              </td>
              <td className="px-3 py-3 text-muted">
                <time dateTime={task.updatedAt}>{task.updatedAt.slice(0, 10)}</time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
