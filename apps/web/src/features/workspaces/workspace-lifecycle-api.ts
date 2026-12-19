import { apiRequest } from '@/lib/api-client';

export type WorkspaceLifecycle = {
  workspaceId: string;
  status: 'ACTIVE' | 'ARCHIVED' | 'DELETION_PENDING';
  archivedAt: string | null;
  archivedByUserId: string | null;
  deletionRequestedAt: string | null;
  deletionRequestedByUserId: string | null;
  deletionConfirmedAt: string | null;
  deletionScheduledFor: string | null;
  deletionCancelledAt: string | null;
};

export type WorkspaceExport = {
  id: string;
  workspaceId: string;
  requestedByUserId: string | null;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'EXPIRED';
  format: string;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  requestedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  expiresAt: string | null;
  failedAt: string | null;
  errorCode: string | null;
  downloadAvailable: boolean;
};

export function getWorkspaceLifecycle(workspaceId: string) {
  return apiRequest<{ lifecycle: WorkspaceLifecycle }>(`/workspaces/${workspaceId}/lifecycle`);
}

export function archiveWorkspace(workspaceId: string) {
  return apiRequest<{ lifecycle: WorkspaceLifecycle }>(`/workspaces/${workspaceId}/archive`, {
    method: 'POST',
    body: { confirm: true },
  });
}

export function unarchiveWorkspace(workspaceId: string) {
  return apiRequest<{ lifecycle: WorkspaceLifecycle }>(`/workspaces/${workspaceId}/unarchive`, {
    method: 'POST',
    body: { confirm: true },
  });
}

export function requestWorkspaceDeletion(
  workspaceId: string,
  input: { currentPassword: string; workspaceSlug: string; confirm: true },
) {
  return apiRequest<{ lifecycle: WorkspaceLifecycle }>(
    `/workspaces/${workspaceId}/deletion/request`,
    {
      method: 'POST',
      body: input,
    },
  );
}

export function cancelWorkspaceDeletion(
  workspaceId: string,
  input: { currentPassword: string; workspaceSlug: string; confirm: true },
) {
  return apiRequest<{ lifecycle: WorkspaceLifecycle }>(
    `/workspaces/${workspaceId}/deletion/cancel`,
    {
      method: 'POST',
      body: input,
    },
  );
}

export function requestWorkspaceExport(workspaceId: string) {
  return apiRequest<{ export: WorkspaceExport }>(`/workspaces/${workspaceId}/exports`, {
    method: 'POST',
    body: {},
  });
}

export function listWorkspaceExports(workspaceId: string, page = 1, limit = 10) {
  return apiRequest<{ items: WorkspaceExport[]; page: number; limit: number; total: number }>(
    `/workspaces/${workspaceId}/exports?page=${page}&limit=${limit}`,
  );
}

export function createWorkspaceExportDownload(workspaceId: string, exportId: string) {
  return apiRequest<{ downloadUrlPath: string; expiresAt: string }>(
    `/workspaces/${workspaceId}/exports/${exportId}/download`,
    { method: 'POST', body: {} },
  );
}
