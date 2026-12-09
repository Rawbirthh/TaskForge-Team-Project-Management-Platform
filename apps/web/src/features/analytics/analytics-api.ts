import { apiRequest } from '@/lib/api-client';
import type { ProjectAnalytics, WorkspaceAnalyticsSummary } from '@/types/analytics';

export interface AnalyticsRangeParams {
  from?: string;
  to?: string;
}

export interface WorkspaceSummaryParams extends AnalyticsRangeParams {
  page?: number;
  limit?: number;
  sort?: 'name' | 'overdue' | 'activeTasks' | 'completedInRange';
  direction?: 'asc' | 'desc';
}

function withQuery(path: string, params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const q = search.toString();
  return q ? `${path}?${q}` : path;
}

export function getProjectAnalytics(
  workspaceId: string,
  projectId: string,
  params: AnalyticsRangeParams = {},
): Promise<ProjectAnalytics> {
  return apiRequest<ProjectAnalytics>(
    withQuery(`/workspaces/${workspaceId}/projects/${projectId}/analytics`, { ...params }),
  );
}

export function getWorkspaceAnalyticsSummary(
  workspaceId: string,
  params: WorkspaceSummaryParams = {},
): Promise<WorkspaceAnalyticsSummary> {
  return apiRequest<WorkspaceAnalyticsSummary>(
    withQuery(`/workspaces/${workspaceId}/analytics/summary`, { ...params }),
  );
}
