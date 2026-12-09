import { apiRequest } from '@/lib/api-client';
import type { MyWorkFilters, MyWorkTasksResponse } from '@/types/my-work';

function setIfPresent(params: URLSearchParams, key: string, value: string | number | undefined) {
  if (value === undefined || value === '') return;
  params.set(key, String(value));
}

export function listMyWorkTasks(
  workspaceId: string,
  filters: MyWorkFilters = {},
): Promise<MyWorkTasksResponse> {
  const params = new URLSearchParams();
  setIfPresent(params, 'scope', filters.scope);
  setIfPresent(params, 'view', filters.view);
  setIfPresent(params, 'statusCategory', filters.statusCategory);
  setIfPresent(params, 'due', filters.due);
  setIfPresent(params, 'archived', filters.archived);
  setIfPresent(params, 'projectId', filters.projectId);
  setIfPresent(params, 'page', filters.page);
  setIfPresent(params, 'limit', filters.limit);
  setIfPresent(params, 'sort', filters.sort);
  setIfPresent(params, 'direction', filters.direction);

  const qs = params.toString();
  return apiRequest<MyWorkTasksResponse>(
    `/workspaces/${workspaceId}/me/tasks${qs ? `?${qs}` : ''}`,
  );
}
