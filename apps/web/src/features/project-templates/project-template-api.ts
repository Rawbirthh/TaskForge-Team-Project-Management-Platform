import { apiRequest } from '@/lib/api-client';
import type { ProjectAccess, ProjectSummary } from '@/types/project';
import type {
  CreateProjectFromTemplateInput,
  ProjectTemplateDetail,
  ProjectTemplateListResponse,
} from '@/types/project-template';

export function listProjectTemplates(
  workspaceId: string,
  params?: { page?: number; limit?: number; q?: string; archived?: 'active' | 'archived' | 'all' },
): Promise<ProjectTemplateListResponse> {
  const search = new URLSearchParams();
  if (params?.page) search.set('page', String(params.page));
  if (params?.limit) search.set('limit', String(params.limit));
  if (params?.q) search.set('q', params.q);
  if (params?.archived) search.set('archived', params.archived);
  const query = search.toString();
  return apiRequest<ProjectTemplateListResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/project-templates${query ? `?${query}` : ''}`,
  );
}

export function getProjectTemplate(
  workspaceId: string,
  templateId: string,
): Promise<ProjectTemplateDetail> {
  return apiRequest<{ template: ProjectTemplateDetail }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/project-templates/${encodeURIComponent(templateId)}`,
  ).then((r) => r.template);
}

export function createTemplateFromProject(
  workspaceId: string,
  input: { sourceProjectId: string; name: string; description?: string },
): Promise<ProjectTemplateDetail> {
  return apiRequest<{ template: ProjectTemplateDetail }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/project-templates/from-project`,
    { method: 'POST', body: input },
  ).then((r) => r.template);
}

export function archiveProjectTemplate(
  workspaceId: string,
  templateId: string,
): Promise<ProjectTemplateDetail> {
  return apiRequest<{ template: ProjectTemplateDetail }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/project-templates/${encodeURIComponent(templateId)}/archive`,
    { method: 'POST' },
  ).then((r) => r.template);
}

export function restoreProjectTemplate(
  workspaceId: string,
  templateId: string,
): Promise<ProjectTemplateDetail> {
  return apiRequest<{ template: ProjectTemplateDetail }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/project-templates/${encodeURIComponent(templateId)}/restore`,
    { method: 'POST' },
  ).then((r) => r.template);
}

export function createProjectFromTemplate(
  workspaceId: string,
  input: CreateProjectFromTemplateInput,
): Promise<{ project: ProjectSummary; access: ProjectAccess }> {
  return apiRequest<{ project: ProjectSummary; access: ProjectAccess }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/from-template`,
    { method: 'POST', body: input },
  );
}
