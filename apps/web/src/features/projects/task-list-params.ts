import type {
  TaskArchivedFilter,
  TaskDueFilter,
  TaskListDirection,
  TaskListSort,
  TaskPriority,
} from '@/types/task';

/** Stable page size for the server-paginated list. */
export const TASK_LIST_PAGE_SIZE = 20;

export const TASK_LIST_PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

export const TASK_LIST_DUE: TaskDueFilter[] = ['OVERDUE', 'UPCOMING', 'NONE'];

export const TASK_LIST_ARCHIVED: TaskArchivedFilter[] = ['ACTIVE', 'ARCHIVED', 'ALL'];

export const TASK_LIST_SORTS: TaskListSort[] = [
  'updatedAt',
  'createdAt',
  'dueDate',
  'priority',
  'key',
];

export const TASK_LIST_DIRECTIONS: TaskListDirection[] = ['asc', 'desc'];

export const TASK_LIST_SORT_LABELS: Record<TaskListSort, string> = {
  updatedAt: 'Last updated',
  createdAt: 'Created',
  dueDate: 'Due date',
  priority: 'Priority',
  key: 'Key',
};

/**
 * Parsed, allowlisted URL state for the task list. Invalid or unknown values
 * fall back to defaults instead of crashing the page; the API still validates
 * independently.
 */
export interface TaskListUrlState {
  page: number;
  q: string;
  statusId: string;
  assigneeId: string;
  priority: TaskPriority | '';
  labelId: string;
  milestoneId: string;
  due: TaskDueFilter | '';
  archived: TaskArchivedFilter;
  sort: TaskListSort;
  direction: TaskListDirection;
}

function parseIntInRange(value: string | null, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function optionalEnum<T extends string>(value: string | null, allowed: readonly T[]): T | '' {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : '';
}

function requiredEnum<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseTaskListParams(params: URLSearchParams): TaskListUrlState {
  return {
    page: parseIntInRange(params.get('page'), 1, 1000, 1),
    q: (params.get('q') ?? '').slice(0, 100),
    statusId: (params.get('statusId') ?? '').slice(0, 64),
    assigneeId: (params.get('assigneeId') ?? '').slice(0, 64),
    priority: optionalEnum(params.get('priority'), TASK_LIST_PRIORITIES),
    labelId: (params.get('labelId') ?? '').slice(0, 64),
    milestoneId: (params.get('milestoneId') ?? '').slice(0, 64),
    due: optionalEnum(params.get('due'), TASK_LIST_DUE),
    archived: requiredEnum(params.get('archived'), TASK_LIST_ARCHIVED, 'ACTIVE'),
    sort: requiredEnum(params.get('sort'), TASK_LIST_SORTS, 'updatedAt'),
    direction: requiredEnum(params.get('direction'), TASK_LIST_DIRECTIONS, 'desc'),
  };
}

/** True when any filter (not sort/pagination) differs from the defaults. */
export function hasTaskListFilters(state: TaskListUrlState): boolean {
  return (
    state.q.trim() !== '' ||
    state.statusId !== '' ||
    state.assigneeId !== '' ||
    state.priority !== '' ||
    state.labelId !== '' ||
    state.milestoneId !== '' ||
    state.due !== '' ||
    state.archived !== 'ACTIVE'
  );
}
