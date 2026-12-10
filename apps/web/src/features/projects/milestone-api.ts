import { apiRequest } from '@/lib/api-client';
import type {
  CreateMilestoneInput,
  Milestone,
  MilestoneListResult,
  UpdateMilestoneInput,
} from '@/types/milestone';

function base(workspaceId: string, projectId: string): string {
  return `/workspaces/${workspaceId}/projects/${projectId}/milestones`;
}

export function listMilestones(
  workspaceId: string,
  projectId: string,
  options: {
    page?: number;
    limit?: number;
    status?: 'OPEN' | 'COMPLETED' | 'ARCHIVED' | 'ALL';
    q?: string;
  } = {},
): Promise<MilestoneListResult> {
  const params = new URLSearchParams();
  params.set('page', String(options.page ?? 1));
  params.set('limit', String(options.limit ?? 20));
  if (options.status) params.set('status', options.status);
  const q = options.q?.trim();
  if (q) params.set('q', q);
  return apiRequest<MilestoneListResult>(`${base(workspaceId, projectId)}?${params.toString()}`);
}

export function createMilestone(
  workspaceId: string,
  projectId: string,
  input: CreateMilestoneInput,
): Promise<{ milestone: Milestone }> {
  return apiRequest<{ milestone: Milestone }>(base(workspaceId, projectId), {
    method: 'POST',
    body: input,
  });
}

export function updateMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
  input: UpdateMilestoneInput,
): Promise<{ milestone: Milestone }> {
  return apiRequest<{ milestone: Milestone }>(`${base(workspaceId, projectId)}/${milestoneId}`, {
    method: 'PATCH',
    body: input,
  });
}

export function completeMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
): Promise<{ milestone: Milestone }> {
  return apiRequest<{ milestone: Milestone }>(
    `${base(workspaceId, projectId)}/${milestoneId}/complete`,
    { method: 'POST' },
  );
}

export function archiveMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
): Promise<{ milestone: Milestone }> {
  return apiRequest<{ milestone: Milestone }>(
    `${base(workspaceId, projectId)}/${milestoneId}/archive`,
    { method: 'POST' },
  );
}

export function reopenMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
): Promise<{ milestone: Milestone }> {
  return apiRequest<{ milestone: Milestone }>(
    `${base(workspaceId, projectId)}/${milestoneId}/reopen`,
    { method: 'POST' },
  );
}
