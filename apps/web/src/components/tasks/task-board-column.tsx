import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Link } from 'react-router';
import { TaskBoardCard } from '@/components/tasks/task-board-card';
import { buildBoardTaskListHref } from '@/features/projects/board-params';
import type { BoardUrlState } from '@/features/projects/board-params';
import type { TaskBoardColumn, TaskBoardStatus } from '@/types/task';

interface TaskBoardColumnProps {
  column: TaskBoardColumn;
  workspaceId: string;
  projectId: string;
  statuses: TaskBoardStatus[];
  canWrite: boolean;
  filters: BoardUrlState;
  hasFilters: boolean;
  pendingTaskId: string | null;
  onStatusChange: (taskId: string, statusId: string) => void;
}

const CATEGORY_LABELS: Record<TaskBoardStatus['category'], string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
};

export function TaskBoardColumnView({
  column,
  workspaceId,
  projectId,
  statuses,
  canWrite,
  filters,
  hasFilters,
  pendingTaskId,
  onStatusChange,
}: TaskBoardColumnProps) {
  const headingId = `board-column-${column.status.id}`;
  const countLabel = column.total === 1 ? '1 task' : `${column.total} tasks`;
  const viewAllHref = buildBoardTaskListHref(workspaceId, projectId, column.status.id, filters);
  const { setNodeRef, isOver } = useDroppable({
    id: `column:${column.status.id}`,
    data: { type: 'column', statusId: column.status.id },
    disabled: !canWrite,
  });

  return (
    <section
      aria-labelledby={headingId}
      className="flex max-w-[22rem] min-w-[18rem] flex-1 flex-col rounded-xl border border-line bg-surface-muted/30 p-5 shadow-[0_1px_0_rgba(255,255,255,0.03)_inset,0_20px_50px_-40px_rgba(0,0,0,0.9)]"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border border-line"
              style={{ backgroundColor: column.status.color ?? 'var(--color-brand)' }}
              aria-hidden="true"
            />
            <h2 id={headingId} className="truncate text-sm font-semibold text-ink">
              {column.status.name}
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted">{CATEGORY_LABELS[column.status.category]}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-medium text-ink">{countLabel}</p>
          {column.hasMore ? (
            <p className="text-xs text-muted">
              Showing {column.items.length} of {column.total}
            </p>
          ) : null}
        </div>
      </div>

      <div
        ref={setNodeRef}
        className={[
          'min-h-24 rounded-md transition-colors',
          isOver && canWrite ? 'bg-brand/5 ring-1 ring-brand/30' : '',
        ].join(' ')}
      >
        {column.items.length === 0 ? (
          <div className="rounded-md border border-dashed border-line bg-surface px-3 py-6 text-center text-sm text-muted">
            {hasFilters ? 'No matching tasks.' : 'No tasks in this status.'}
          </div>
        ) : (
          <SortableContext
            items={column.items.map((task) => task.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="space-y-3" aria-label={`${column.status.name} tasks`}>
              {column.items.map((task) => (
                <TaskBoardCard
                  key={task.id}
                  task={task}
                  workspaceId={workspaceId}
                  projectId={projectId}
                  statuses={statuses}
                  canWrite={canWrite}
                  isPending={pendingTaskId === task.id}
                  onStatusChange={onStatusChange}
                />
              ))}
            </ul>
          </SortableContext>
        )}
      </div>

      {column.hasMore ? (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-2 text-xs text-muted">
            Showing first {column.items.length}. Reorder within visible cards or use View all.
          </p>
          <Link
            to={viewAllHref}
            className="text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
          >
            View all {column.total} in {column.status.name}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
