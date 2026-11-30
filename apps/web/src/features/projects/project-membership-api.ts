import { apiRequest } from '@/lib/api-client';
import type {
  AddProjectMemberInput,
  ProjectMember,
  ProjectMemberListResponse,
  UpdateProjectMemberInput,
} from '@/types/project';

export interface ProjectMemberFilters {
  status?: 'ACTIVE' | 'REMOVED';
  q?: string;
}

export function listProjectMembers(
  workspaceId: string,
  projectId: string,
  page = 1,
  limit = 20,
  filters: ProjectMemberFilters = {},
): Promise<ProjectMemberListResponse> {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (filters.status) params.set('status', filters.status);
  if (filters.q) params.set('q', filters.q);
  return apiRequest<ProjectMemberListResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/members?${params}`,
  );
}

export function addProjectMember(
  workspaceId: string,
  projectId: string,
  input: AddProjectMemberInput,
): Promise<{ member: ProjectMember }> {
  return apiRequest<{ member: ProjectMember }>(
    `/workspaces/${workspaceId}/projects/${projectId}/members`,
    { method: 'POST', body: input },
  );
}

export function updateProjectMember(
  workspaceId: string,
  projectId: string,
  membershipId: string,
  input: UpdateProjectMemberInput,
): Promise<{ member: ProjectMember }> {
  return apiRequest<{ member: ProjectMember }>(
    `/workspaces/${workspaceId}/projects/${projectId}/members/${membershipId}`,
    { method: 'PATCH', body: input },
  );
}

export function removeProjectMember(
  workspaceId: string,
  projectId: string,
  membershipId: string,
): Promise<void> {
  return apiRequest<void>(
    `/workspaces/${workspaceId}/projects/${projectId}/members/${membershipId}`,
    { method: 'DELETE' },
  );
}
