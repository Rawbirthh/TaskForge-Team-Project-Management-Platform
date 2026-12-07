import { apiRequest } from '@/lib/api-client';
import type { ProjectActivityListResponse } from '@/types/project-activity';

export interface ProjectActivityListParams {
  page?: number;
  limit?: number;
  eventType?: string;
  actorUserId?: string;
}

export function listProjectActivity(
  workspaceId: string,
  projectId: string,
  params: ProjectActivityListParams = {},
): Promise<ProjectActivityListResponse> {
  const search = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 10),
  });
  if (params.eventType) search.set('eventType', params.eventType);
  if (params.actorUserId) search.set('actorUserId', params.actorUserId);

  return apiRequest<ProjectActivityListResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/activity?${search.toString()}`,
  );
}
