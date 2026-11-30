import type { WorkflowStatusCategory } from '@/types/project';

/** Public, nested status projection returned with a task (never a raw Prisma record). */
export interface TaskStatus {
  id: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
}

/** Task detail DTO. All timestamps are serialized ISO strings. */
export interface Task {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  status: TaskStatus;
  createdBy: { id: string; displayName: string };
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TaskDto = Task;

export interface CreateTaskInput {
  title: string;
  description?: string | undefined;
  statusId?: string | undefined;
}

export interface UpdateTaskInput {
  title?: string | undefined;
  description?: string | null | undefined;
  statusId?: string | undefined;
}
