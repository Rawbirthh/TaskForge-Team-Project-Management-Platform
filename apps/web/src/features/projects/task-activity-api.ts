import { apiRequest } from '@/lib/api-client';
import type { TaskActivityListResponse } from '@/types/task-activity';

export function listTaskActivity(
  workspaceId: string,
  projectId: string,
  taskId: string,
  options: { page?: number; limit?: number } = {},
): Promise<TaskActivityListResponse> {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    limit: String(options.limit ?? 20),
  });
  return apiRequest<TaskActivityListResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/activity?${params.toString()}`,
  );
}
