import { apiRequest } from '@/lib/api-client';
import type { CreateTaskInput, Task, UpdateTaskInput } from '@/types/task';

function taskPath(workspaceId: string, projectId: string): string {
  return `/workspaces/${workspaceId}/projects/${projectId}/tasks`;
}

export function getTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<{ task: Task }> {
  return apiRequest<{ task: Task }>(`${taskPath(workspaceId, projectId)}/${taskId}`);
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
