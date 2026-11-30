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
}
