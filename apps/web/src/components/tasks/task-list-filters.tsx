import { TASK_LIST_SORT_LABELS, type TaskListUrlState } from '@/features/projects/task-list-params';
import { TASK_PRIORITY_LABELS } from '@/components/tasks/task-priority';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ProjectLabel } from '@/types/project-label';
import type { ProjectMember, WorkflowStatus } from '@/types/project';
import type { Milestone } from '@/types/milestone';

const selectClassName =
  'h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink transition-colors focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70';

interface TaskListFiltersProps {
  state: TaskListUrlState;
  statuses: WorkflowStatus[];
  labels: ProjectLabel[];
  members: ProjectMember[];
  milestones: Milestone[];
  hasFilters: boolean;
  onChange: (patch: Record<string, string | undefined>) => void;
  onReset: () => void;
}

/**
 * URL-backed filter controls. Every change is reported to the page, which
 * writes it to the query string and resets pagination. Controls are native
 * inputs so keyboard and screen-reader behavior come for free.
 */
export function TaskListFilters({
  state,
  statuses,
  labels,
  members,
  milestones,
  hasFilters,
  onChange,
  onReset,
}: TaskListFiltersProps) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="task-search" className="mb-1 block text-sm font-medium text-ink">
            Search
          </label>
          <Input
            id="task-search"
            value={state.q}
            placeholder="Key or title"
            maxLength={100}
            onChange={(event) => onChange({ q: event.target.value, page: undefined })}
          />
        </div>
        <div>
          <label htmlFor="task-status-filter" className="mb-1 block text-sm font-medium text-ink">
            Status
          </label>
          <select
            id="task-status-filter"
            value={state.statusId}
            onChange={(event) => onChange({ statusId: event.target.value, page: undefined })}
            className={selectClassName}
          >
            <option value="">All statuses</option>
            {statuses.map((status) => (
              <option key={status.id} value={status.id}>
                {status.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="task-assignee-filter" className="mb-1 block text-sm font-medium text-ink">
            Assignee
          </label>
          <select
            id="task-assignee-filter"
            value={state.assigneeId}
            onChange={(event) => onChange({ assigneeId: event.target.value, page: undefined })}
            className={selectClassName}
          >
            <option value="">Anyone</option>
            <option value="UNASSIGNED">Unassigned</option>
            {members.map((member) => (
              <option key={member.user.id} value={member.user.id}>
                {member.user.displayName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="task-priority-filter" className="mb-1 block text-sm font-medium text-ink">
            Priority
          </label>
          <select
            id="task-priority-filter"
            value={state.priority}
            onChange={(event) => onChange({ priority: event.target.value, page: undefined })}
            className={selectClassName}
          >
            <option value="">Any priority</option>
            {Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="task-label-filter" className="mb-1 block text-sm font-medium text-ink">
            Label
          </label>
          <select
            id="task-label-filter"
            value={state.labelId}
            onChange={(event) => onChange({ labelId: event.target.value, page: undefined })}
            className={selectClassName}
          >
            <option value="">Any label</option>
            {labels.map((label) => (
              <option key={label.id} value={label.id}>
                {label.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="task-milestone-filter"
            className="mb-1 block text-sm font-medium text-ink"
          >
            Milestone
          </label>
          <select
            id="task-milestone-filter"
            value={state.milestoneId}
            onChange={(event) => onChange({ milestoneId: event.target.value, page: undefined })}
            className={selectClassName}
          >
            <option value="">Any milestone</option>
            {milestones.map((milestone) => (
              <option key={milestone.id} value={milestone.id}>
                {milestone.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="task-due-filter" className="mb-1 block text-sm font-medium text-ink">
            Due date
          </label>
          <select
            id="task-due-filter"
            value={state.due}
            onChange={(event) => onChange({ due: event.target.value, page: undefined })}
            className={selectClassName}
          >
            <option value="">Any due date</option>
            <option value="OVERDUE">Overdue</option>
            <option value="UPCOMING">Upcoming</option>
            <option value="NONE">No due date</option>
          </select>
        </div>
        <div>
          <label htmlFor="task-archived-filter" className="mb-1 block text-sm font-medium text-ink">
            Archived
          </label>
          <select
            id="task-archived-filter"
            value={state.archived}
            onChange={(event) =>
              onChange({ archived: event.target.value || 'ACTIVE', page: undefined })
            }
            className={selectClassName}
          >
            <option value="ACTIVE">Active tasks</option>
            <option value="ARCHIVED">Archived tasks</option>
            <option value="ALL">All tasks</option>
          </select>
        </div>
        <div>
          <label htmlFor="task-sort-select" className="mb-1 block text-sm font-medium text-ink">
            Sort by
          </label>
          <div className="flex gap-2">
            <select
              id="task-sort-select"
              value={state.sort}
              onChange={(event) => onChange({ sort: event.target.value, page: undefined })}
              className={selectClassName}
            >
              {Object.entries(TASK_LIST_SORT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="secondary"
              aria-label={`Sort direction: ${state.direction === 'asc' ? 'ascending' : 'descending'}`}
              onClick={() =>
                onChange({
                  direction: state.direction === 'asc' ? 'desc' : 'asc',
                  page: undefined,
                })
              }
            >
              {state.direction === 'asc' ? 'Asc' : 'Desc'}
            </Button>
          </div>
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" disabled={!hasFilters} onClick={onReset}>
          Reset filters
        </Button>
      </div>
    </div>
  );
}
