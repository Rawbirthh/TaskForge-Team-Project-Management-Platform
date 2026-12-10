import { apiRequest } from '@/lib/api-client';
import type {
  CreateTaskRecurrenceInput,
  TaskRecurrence,
  TaskRecurrenceListResponse,
  UpdateTaskRecurrenceInput,
} from '@/types/task-recurrence';

export function listTaskRecurrences(
  workspaceId: string,
  projectId: string,
  params?: { page?: number; limit?: number; status?: string },
) {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.status) qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ recurrence: never } | TaskRecurrenceListResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/task-recurrences${suffix}`,
  ) as Promise<TaskRecurrenceListResponse>;
}
export function createTaskRecurrence(
  workspaceId: string,
  projectId: string,
  input: CreateTaskRecurrenceInput,
) {
  return apiRequest<{ recurrence: TaskRecurrence }>(
    `/workspaces/${workspaceId}/projects/${projectId}/task-recurrences`,
    { method: 'POST', body: input },
  );
}
export function updateTaskRecurrence(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  input: UpdateTaskRecurrenceInput,
) {
  return apiRequest<{ recurrence: TaskRecurrence }>(
    `/workspaces/${workspaceId}/projects/${projectId}/task-recurrences/${recurrenceId}`,
    { method: 'PATCH', body: input },
  );
}
export function pauseTaskRecurrence(workspaceId: string, projectId: string, recurrenceId: string) {
  return apiRequest<{ recurrence: TaskRecurrence }>(
    `/workspaces/${workspaceId}/projects/${projectId}/task-recurrences/${recurrenceId}/pause`,
    { method: 'POST', body: {} },
  );
}
export function resumeTaskRecurrence(workspaceId: string, projectId: string, recurrenceId: string) {
  return apiRequest<{ recurrence: TaskRecurrence }>(
    `/workspaces/${workspaceId}/projects/${projectId}/task-recurrences/${recurrenceId}/resume`,
    { method: 'POST', body: {} },
  );
}
export function endTaskRecurrence(workspaceId: string, projectId: string, recurrenceId: string) {
  return apiRequest<{ recurrence: TaskRecurrence }>(
    `/workspaces/${workspaceId}/projects/${projectId}/task-recurrences/${recurrenceId}/end`,
    { method: 'POST', body: {} },
  );
}
