import type { WorkflowStatusCategory } from '@/types/project';

/** Stable machine values; display labels are a frontend-only mapping. */
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

/** Public, nested status projection returned with a task (never a raw Prisma record). */
export interface TaskStatus {
  id: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
}

/** Lightweight label projection embedded in a task DTO (no timestamps or project id). */
export interface TaskLabel {
  id: string;
  name: string;
  color: string | null;
}

export interface TaskAssignee {
  id: string;
  displayName: string;
}

export interface TaskParentSummary {
  id: string;
  key: string;
  title: string;
  archivedAt: string | null;
}

export interface TaskMilestoneSummary {
  id: string;
  name: string;
  status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
  targetDate: string | null;
}

export interface SubtaskProgress {
  total: number;
  completed: number;
}

export interface TaskDependencySummary {
  blockedByIncompleteCount: number;
  blockingCount: number;
}

export interface TaskRecurrenceSummary {
  id: string;
  title: string;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  interval: number;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
}

/** Task detail DTO. Timestamps are ISO strings; dates are `YYYY-MM-DD` or null. */
export interface Task {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  status: TaskStatus;
  createdBy: TaskAssignee;
  assigneeId: string | null;
  assignee: TaskAssignee | null;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  estimate: number | null;
  labels: TaskLabel[];
  parentTaskId: string | null;
  parent: TaskParentSummary | null;
  milestoneId: string | null;
  milestone: TaskMilestoneSummary | null;
  recurrenceId?: string | null;
  recurrenceOccurrenceDate?: string | null;
  recurrence?: TaskRecurrenceSummary | null;
  subtaskProgress: SubtaskProgress;
  dependencySummary: TaskDependencySummary;
  commentCount: number;
  watcherCount: number;
  isWatching: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TaskDto = Task;

export interface CreateTaskInput {
  title: string;
  description?: string | undefined;
  statusId?: string | undefined;
  assigneeId?: string | null | undefined;
  priority?: TaskPriority | undefined;
  startDate?: string | null | undefined;
  dueDate?: string | null | undefined;
  estimate?: number | null | undefined;
  labelIds?: string[] | undefined;
  parentTaskId?: string | undefined;
  milestoneId?: string | null | undefined;
}

/** Every field is optional. `null`/`[]` clear; omission leaves the value unchanged. */
export interface UpdateTaskInput {
  title?: string | undefined;
  description?: string | null | undefined;
  statusId?: string | undefined;
  assigneeId?: string | null | undefined;
  priority?: TaskPriority | undefined;
  startDate?: string | null | undefined;
  dueDate?: string | null | undefined;
  estimate?: number | null | undefined;
  labelIds?: string[] | undefined;
  milestoneId?: string | null | undefined;
}

export interface MoveTaskInput {
  statusId: string;
  beforeTaskId?: string | null | undefined;
  afterTaskId?: string | null | undefined;
  expectedUpdatedAt: string;
}

/** List view DTO: the detail DTO minus the heavy `description` field and detail-only relations. */
export type TaskListItem = Omit<
  Task,
  | 'description'
  | 'parent'
  | 'subtaskProgress'
  | 'dependencySummary'
  | 'commentCount'
  | 'watcherCount'
  | 'isWatching'
>;

export type TaskListSort = 'createdAt' | 'updatedAt' | 'dueDate' | 'priority' | 'key';
export type TaskListDirection = 'asc' | 'desc';
export type TaskArchivedFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';
export type TaskDueFilter = 'OVERDUE' | 'UPCOMING' | 'NONE';

/** Query state for the project task list. Single-value filters (Feature 16). */
export interface TaskListFilters {
  page?: number | undefined;
  limit?: number | undefined;
  q?: string | undefined;
  statusId?: string | undefined;
  /** A user id, or the literal `UNASSIGNED` for tasks without an assignee. */
  assigneeId?: string | undefined;
  priority?: TaskPriority | undefined;
  labelId?: string | undefined;
  milestoneId?: string | undefined;
  due?: TaskDueFilter | undefined;
  archived?: TaskArchivedFilter | undefined;
  sort?: TaskListSort | undefined;
  direction?: TaskListDirection | undefined;
}

export interface TaskListResponse {
  items: TaskListItem[];
  page: number;
  limit: number;
  total: number;
}

/** Board filters are single-value (Feature 17). No search/sort/archived/page. */
export interface TaskBoardFilters {
  assigneeId?: string | undefined;
  priority?: TaskPriority | undefined;
  labelId?: string | undefined;
  milestoneId?: string | undefined;
  due?: TaskDueFilter | undefined;
}

export interface TaskBoardStatus {
  id: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
  position: number;
}

export interface TaskBoardColumn {
  status: TaskBoardStatus;
  total: number;
  items: TaskListItem[];
  hasMore: boolean;
}

export interface TaskBoardResponse {
  projectId: string;
  limit: number;
  total: number;
  columns: TaskBoardColumn[];
}

export interface SubtaskListResponse {
  parentTaskId: string;
  progress: SubtaskProgress;
  items: TaskListItem[];
  page: number;
  limit: number;
  total: number;
}
