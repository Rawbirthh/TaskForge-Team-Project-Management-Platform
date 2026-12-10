import { apiRequest } from '@/lib/api-client';
import type { TaskChecklistResponse } from '@/types/task-checklist';

function base(workspaceId: string, projectId: string, taskId: string) {
  return `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`;
}

export function getTaskChecklist(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<TaskChecklistResponse> {
  return apiRequest<TaskChecklistResponse>(`${base(workspaceId, projectId, taskId)}/checklist`);
}

export function createTaskChecklistItem(
  workspaceId: string,
  projectId: string,
  taskId: string,
  text: string,
): Promise<TaskChecklistResponse> {
  return apiRequest<TaskChecklistResponse>(
    `${base(workspaceId, projectId, taskId)}/checklist-items`,
    {
      method: 'POST',
      body: { text },
    },
  );
}

export function updateTaskChecklistItem(
  workspaceId: string,
  projectId: string,
  taskId: string,
  itemId: string,
  input: { text?: string; isCompleted?: boolean; position?: number },
): Promise<TaskChecklistResponse> {
  return apiRequest<TaskChecklistResponse>(
    `${base(workspaceId, projectId, taskId)}/checklist-items/${encodeURIComponent(itemId)}`,
    { method: 'PATCH', body: input },
  );
}

export function reorderTaskChecklistItems(
  workspaceId: string,
  projectId: string,
  taskId: string,
  orderedItemIds: string[],
): Promise<TaskChecklistResponse> {
  return apiRequest<TaskChecklistResponse>(
    `${base(workspaceId, projectId, taskId)}/checklist-items/reorder`,
    {
      method: 'POST',
      body: { orderedItemIds },
    },
  );
}

export function deleteTaskChecklistItem(
  workspaceId: string,
  projectId: string,
  taskId: string,
  itemId: string,
): Promise<TaskChecklistResponse> {
  return apiRequest<TaskChecklistResponse>(
    `${base(workspaceId, projectId, taskId)}/checklist-items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' },
  );
}
