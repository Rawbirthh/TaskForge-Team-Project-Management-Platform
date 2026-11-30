import { apiRequest } from '@/lib/api-client';
import type {
  CreateProjectLabelInput,
  ProjectLabel,
  ProjectLabelListFilters,
  ProjectLabelListResponse,
  UpdateProjectLabelInput,
} from '@/types/project-label';

function labelPath(workspaceId: string, projectId: string): string {
  return `/workspaces/${workspaceId}/projects/${projectId}/labels`;
}

export function listProjectLabels(
  workspaceId: string,
  projectId: string,
  filters: ProjectLabelListFilters = {},
): Promise<ProjectLabelListResponse> {
  // Always send bounded pagination values; the API caps `limit` at 50.
  const params = new URLSearchParams({
    page: String(filters.page ?? 1),
    limit: String(filters.limit ?? 20),
  });
  if (filters.q !== undefined && filters.q.trim() !== '') params.set('q', filters.q.trim());
  return apiRequest<ProjectLabelListResponse>(`${labelPath(workspaceId, projectId)}?${params}`);
}

export function createProjectLabel(
  workspaceId: string,
  projectId: string,
  input: CreateProjectLabelInput,
): Promise<{ label: ProjectLabel }> {
  return apiRequest<{ label: ProjectLabel }>(labelPath(workspaceId, projectId), {
    method: 'POST',
    body: input,
  });
}

export function updateProjectLabel(
  workspaceId: string,
  projectId: string,
  labelId: string,
  input: UpdateProjectLabelInput,
): Promise<{ label: ProjectLabel }> {
  return apiRequest<{ label: ProjectLabel }>(`${labelPath(workspaceId, projectId)}/${labelId}`, {
    method: 'PATCH',
    body: input,
  });
}

export function deleteProjectLabel(
  workspaceId: string,
  projectId: string,
  labelId: string,
): Promise<void> {
  return apiRequest<void>(`${labelPath(workspaceId, projectId)}/${labelId}`, {
    method: 'DELETE',
  });
}
