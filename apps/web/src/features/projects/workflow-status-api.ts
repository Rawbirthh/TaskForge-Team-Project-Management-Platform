import { apiRequest } from '@/lib/api-client';
import type {
  CreateWorkflowStatusInput,
  ReorderWorkflowStatusesInput,
  UpdateWorkflowStatusInput,
  WorkflowStatus,
  WorkflowStatusListResponse,
} from '@/types/project';

export function listWorkflowStatuses(
  workspaceId: string,
  projectId: string,
): Promise<WorkflowStatusListResponse> {
  return apiRequest<WorkflowStatusListResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`,
  );
}

export function createWorkflowStatus(
  workspaceId: string,
  projectId: string,
  input: CreateWorkflowStatusInput,
): Promise<{ status: WorkflowStatus }> {
  return apiRequest<{ status: WorkflowStatus }>(
    `/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`,
    { method: 'POST', body: input },
  );
}

export function updateWorkflowStatus(
  workspaceId: string,
  projectId: string,
  statusId: string,
  input: UpdateWorkflowStatusInput,
): Promise<{ status: WorkflowStatus }> {
  return apiRequest<{ status: WorkflowStatus }>(
    `/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses/${statusId}`,
    { method: 'PATCH', body: input },
  );
}

export function reorderWorkflowStatuses(
  workspaceId: string,
  projectId: string,
  input: ReorderWorkflowStatusesInput,
): Promise<WorkflowStatusListResponse> {
  return apiRequest<WorkflowStatusListResponse>(
    `/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses/reorder`,
    { method: 'POST', body: input },
  );
}

export function deleteWorkflowStatus(
  workspaceId: string,
  projectId: string,
  statusId: string,
  migrateToStatusId?: string,
): Promise<void> {
  return apiRequest<void>(
    `/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses/${statusId}`,
    { method: 'DELETE', body: migrateToStatusId ? { migrateToStatusId } : undefined },
  );
}
