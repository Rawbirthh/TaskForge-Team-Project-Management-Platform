import type { TaskDueFilter, TaskPriority } from '@/types/task';
import { TASK_LIST_DUE, TASK_LIST_PRIORITIES } from '@/features/projects/task-list-params';

export const BOARD_COLUMN_LIMIT = 20;

export interface BoardUrlState {
  assigneeId: string;
  priority: TaskPriority | '';
  labelId: string;
  due: TaskDueFilter | '';
}

function optionalEnum<T extends string>(value: string | null, allowed: readonly T[]): T | '' {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : '';
}

export function parseBoardParams(params: URLSearchParams): BoardUrlState {
  return {
    assigneeId: (params.get('assigneeId') ?? '').slice(0, 64),
    priority: optionalEnum(params.get('priority'), TASK_LIST_PRIORITIES),
    labelId: (params.get('labelId') ?? '').slice(0, 64),
    due: optionalEnum(params.get('due'), TASK_LIST_DUE),
  };
}

export function hasBoardFilters(state: BoardUrlState): boolean {
  return (
    state.assigneeId !== '' || state.priority !== '' || state.labelId !== '' || state.due !== ''
  );
}

export function buildBoardFilters(state: BoardUrlState): {
  assigneeId?: string;
  priority?: TaskPriority;
  labelId?: string;
  due?: TaskDueFilter;
} {
  return {
    ...(state.assigneeId ? { assigneeId: state.assigneeId } : {}),
    ...(state.priority ? { priority: state.priority } : {}),
    ...(state.labelId ? { labelId: state.labelId } : {}),
    ...(state.due ? { due: state.due } : {}),
  };
}

/** Link to the full paginated task list for one column, preserving board filters. */
export function buildBoardTaskListHref(
  workspaceId: string,
  projectId: string,
  statusId: string,
  state: BoardUrlState,
): string {
  const params = new URLSearchParams({
    workspaceId,
    statusId,
    archived: 'ACTIVE',
    sort: 'updatedAt',
    direction: 'desc',
    page: '1',
  });
  if (state.assigneeId) params.set('assigneeId', state.assigneeId);
  if (state.priority) params.set('priority', state.priority);
  if (state.labelId) params.set('labelId', state.labelId);
  if (state.due) params.set('due', state.due);
  return `/app/projects/${projectId}/tasks?${params.toString()}`;
}
