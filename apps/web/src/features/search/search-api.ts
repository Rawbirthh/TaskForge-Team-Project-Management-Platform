import { apiRequest } from '@/lib/api-client';
import type { SearchFilters, WorkspaceSearchResponse } from '@/types/search';

function setIfPresent(params: URLSearchParams, key: string, value: string | number | undefined) {
  if (value === undefined || value === '') return;
  params.set(key, String(value));
}

export function searchWorkspace(
  workspaceId: string,
  filters: SearchFilters,
): Promise<WorkspaceSearchResponse> {
  const params = new URLSearchParams();
  setIfPresent(params, 'q', filters.q?.trim() || undefined);
  setIfPresent(params, 'scope', filters.scope);
  setIfPresent(params, 'projectPage', filters.projectPage);
  setIfPresent(params, 'projectLimit', filters.projectLimit);
  setIfPresent(params, 'taskPage', filters.taskPage);
  setIfPresent(params, 'taskLimit', filters.taskLimit);
  setIfPresent(params, 'projectStatus', filters.projectStatus);
  setIfPresent(params, 'projectVisibility', filters.projectVisibility);
  setIfPresent(params, 'projectSort', filters.projectSort);
  setIfPresent(params, 'projectDirection', filters.projectDirection);
  setIfPresent(params, 'projectId', filters.projectId);
  setIfPresent(params, 'statusId', filters.statusId);
  setIfPresent(params, 'statusCategory', filters.statusCategory);
  setIfPresent(params, 'assigneeId', filters.assigneeId);
  setIfPresent(params, 'priority', filters.priority);
  setIfPresent(params, 'labelId', filters.labelId);
  setIfPresent(params, 'due', filters.due);
  setIfPresent(params, 'taskState', filters.taskState);
  setIfPresent(params, 'taskSort', filters.taskSort);
  setIfPresent(params, 'taskDirection', filters.taskDirection);

  const qs = params.toString();
  return apiRequest<WorkspaceSearchResponse>(
    `/workspaces/${workspaceId}/search${qs ? `?${qs}` : ''}`,
  );
}
