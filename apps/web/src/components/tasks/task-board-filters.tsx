import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TASK_PRIORITY_LABELS } from '@/components/tasks/task-priority';
import type { BoardUrlState } from '@/features/projects/board-params';
import type { ProjectLabel } from '@/types/project-label';
import type { ProjectMember } from '@/types/project';

interface TaskBoardFiltersProps {
  value: BoardUrlState;
  members: ProjectMember[];
  labels: ProjectLabel[];
  onChange: (next: Partial<BoardUrlState>) => void;
  onReset: () => void;
  hasFilters: boolean;
}

const selectClass =
  'flex h-10 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas';

export function TaskBoardFilters({
  value,
  members,
  labels,
  onChange,
  onReset,
  hasFilters,
}: TaskBoardFiltersProps) {
  return (
    <Card aria-label="Board filters">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base">Filters</CardTitle>
          <CardDescription>
            Filters apply to every column and count. Results come from the server.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onReset}
          disabled={!hasFilters}
        >
          Reset filters
        </Button>
      </CardHeader>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink">Assignee</span>
          <select
            className={selectClass}
            value={value.assigneeId}
            onChange={(e) => onChange({ assigneeId: e.target.value })}
          >
            <option value="">Anyone</option>
            <option value="UNASSIGNED">Unassigned</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.user.displayName}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink">Priority</span>
          <select
            className={selectClass}
            value={value.priority}
            onChange={(e) => onChange({ priority: e.target.value as BoardUrlState['priority'] })}
          >
            <option value="">Any priority</option>
            {Object.entries(TASK_PRIORITY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink">Label</span>
          <select
            className={selectClass}
            value={value.labelId}
            onChange={(e) => onChange({ labelId: e.target.value })}
          >
            <option value="">Any label</option>
            {labels.map((label) => (
              <option key={label.id} value={label.id}>
                {label.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink">Due date</span>
          <select
            className={selectClass}
            value={value.due}
            onChange={(e) => onChange({ due: e.target.value as BoardUrlState['due'] })}
          >
            <option value="">Any due date</option>
            <option value="OVERDUE">Overdue</option>
            <option value="UPCOMING">Upcoming / today</option>
            <option value="NONE">No due date</option>
          </select>
        </label>
      </div>
    </Card>
  );
}
