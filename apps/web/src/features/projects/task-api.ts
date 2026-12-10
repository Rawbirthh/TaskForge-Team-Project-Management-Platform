import { apiRequest } from '@/lib/api-client';
import type {
  CreateTaskInput,
  MoveTaskInput,
  SubtaskListResponse,
  Task,
  TaskBoardFilters,
  TaskBoardResponse,
  TaskListFilters,
  TaskListResponse,
  UpdateTaskInput,
} from '@/types/task';
import type { TaskWatchState, TaskWatcherListResult } from '@/types/task-watcher';
import type {
  CreateTaskDependencyInput,
  TaskDependencyDto,
  TaskDependencyListResult,
} from '@/types/task-dependency';

function taskPath(workspaceId: string, projectId: string): string {
  return `/workspaces/${workspaceId}/projects/${projectId}/tasks`;
}

/**
 * Bounded list request. Pagination, archived scope, sort, and direction always
 * have safe defaults; empty filter values are omitted so the API applies its
 * own defaults. The API caps `limit` at 50.
 */
export function listTasks(
  workspaceId: string,
  projectId: string,
  filters: TaskListFilters = {},
): Promise<TaskListResponse> {
  const params = new URLSearchParams({
    page: String(filters.page ?? 1),
    limit: String(filters.limit ?? 20),
    archived: filters.archived ?? 'ACTIVE',
    sort: filters.sort ?? 'updatedAt',
    direction: filters.direction ?? 'desc',
  });

  const q = filters.q?.trim();
  if (q) params.set('q', q);
  if (filters.statusId) params.set('statusId', filters.statusId);
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.labelId) params.set('labelId', filters.labelId);
  if (filters.milestoneId) params.set('milestoneId', filters.milestoneId);
  if (filters.due) params.set('due', filters.due);

  return apiRequest<TaskListResponse>(`${taskPath(workspaceId, projectId)}?${params.toString()}`);
}

/**
 * Bounded board projection. One page per column (default 20, max 50); empty
 * filters are omitted. The server is authoritative for scoping and counts.
 */
export function getProjectBoard(
  workspaceId: string,
  projectId: string,
  filters: TaskBoardFilters = {},
  limit = 20,
): Promise<TaskBoardResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.labelId) params.set('labelId', filters.labelId);
  if (filters.milestoneId) params.set('milestoneId', filters.milestoneId);
  if (filters.due) params.set('due', filters.due);
  return apiRequest<TaskBoardResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/board?${params.toString()}`,
  );
}

export function getTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(`${taskPath(workspaceId, projectId)}/${taskId}`);
}

export function listSubtasks(
  workspaceId: string,
  projectId: string,
  taskId: string,
  options: { page?: number; limit?: number; archived?: 'ACTIVE' | 'ARCHIVED' | 'ALL' } = {},
): Promise<SubtaskListResponse> {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    limit: String(options.limit ?? 20),
    archived: options.archived ?? 'ACTIVE',
  });
  return apiRequest<SubtaskListResponse>(
    `${taskPath(workspaceId, projectId)}/${taskId}/subtasks?${params.toString()}`,
  );
}

export function createTask(
  workspaceId: string,
  projectId: string,
  input: CreateTaskInput,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(taskPath(workspaceId, projectId), {
    method: 'POST',
    body: input,
  });
}

export function updateTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: UpdateTaskInput,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(`${taskPath(workspaceId, projectId)}/${taskId}`, {
    method: 'PATCH',
    body: input,
  });
}

export function moveTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: MoveTaskInput,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(`${taskPath(workspaceId, projectId)}/${taskId}/move`, {
    method: 'POST',
    body: input,
  });
}

export function archiveTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(`${taskPath(workspaceId, projectId)}/${taskId}/archive`, {
    method: 'POST',
  });
}

export function restoreTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(`${taskPath(workspaceId, projectId)}/${taskId}/restore`, {
    method: 'POST',
  });
}

export function listTaskWatchers(
  workspaceId: string,
  projectId: string,
  taskId: string,
  options?: { page?: number; limit?: number },
): Promise<TaskWatcherListResult> {
  const params = new URLSearchParams();
  params.set('page', String(options?.page ?? 1));
  params.set('limit', String(options?.limit ?? 20));
  return apiRequest<TaskWatcherListResult>(
    `${taskPath(workspaceId, projectId)}/${taskId}/watchers?${params.toString()}`,
  );
}

export function watchTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<TaskWatchState> {
  return apiRequest<TaskWatchState>(`${taskPath(workspaceId, projectId)}/${taskId}/watch`, {
    method: 'POST',
  });
}

export function unwatchTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<TaskWatchState> {
  return apiRequest<TaskWatchState>(`${taskPath(workspaceId, projectId)}/${taskId}/watch`, {
    method: 'DELETE',
  });
}

export function listTaskDependencies(
  workspaceId: string,
  projectId: string,
  taskId: string,
  limitPerSide = 50,
): Promise<TaskDependencyListResult> {
  const params = new URLSearchParams({ limitPerSide: String(limitPerSide) });
  return apiRequest<TaskDependencyListResult>(
    `${taskPath(workspaceId, projectId)}/${taskId}/dependencies?${params.toString()}`,
  );
}

export function createTaskDependency(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: CreateTaskDependencyInput,
): Promise<{ dependency: TaskDependencyDto }> {
  return apiRequest<{ dependency: TaskDependencyDto }>(
    `${taskPath(workspaceId, projectId)}/${taskId}/dependencies`,
    {
      method: 'POST',
      body: input,
    },
  );
}

export function deleteTaskDependency(
  workspaceId: string,
  projectId: string,
  taskId: string,
  dependencyId: string,
): Promise<{ deleted: true; dependencyId: string }> {
  return apiRequest<{ deleted: true; dependencyId: string }>(
    `${taskPath(workspaceId, projectId)}/${taskId}/dependencies/${dependencyId}`,
    { method: 'DELETE' },
  );
}
