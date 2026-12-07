import { apiRequest, getAccessToken } from '@/lib/api-client';
import type {
  InitAttachmentUploadResponse,
  TaskAttachmentListResponse,
} from '@/types/task-attachment';

function base(workspaceId: string, projectId: string, taskId: string): string {
  return `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments`;
}

export function listTaskAttachments(
  workspaceId: string,
  projectId: string,
  taskId: string,
  page = 1,
): Promise<TaskAttachmentListResponse> {
  const params = new URLSearchParams({ page: String(page), limit: '20' });
  return apiRequest<TaskAttachmentListResponse>(
    `${base(workspaceId, projectId, taskId)}?${params.toString()}`,
  );
}

export function initTaskAttachmentUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { fileName: string; contentType: string; sizeBytes: number },
): Promise<InitAttachmentUploadResponse> {
  return apiRequest<InitAttachmentUploadResponse>(
    `${base(workspaceId, projectId, taskId)}/init-upload`,
    {
      method: 'POST',
      body: input,
    },
  );
}

export async function uploadFileToUrl(
  uploadUrl: string,
  file: File,
  headers: Record<string, string>,
): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      ...headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('File upload failed');
  }
}

export function confirmTaskAttachment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
): Promise<{ attachment: unknown }> {
  return apiRequest<{ attachment: unknown }>(
    `${base(workspaceId, projectId, taskId)}/${attachmentId}/confirm`,
    {
      method: 'POST',
    },
  );
}

export function getTaskAttachmentDownload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
): Promise<{ download: { url: string; expiresAt: string; method: 'GET' } }> {
  return apiRequest<{ download: { url: string; expiresAt: string; method: 'GET' } }>(
    `${base(workspaceId, projectId, taskId)}/${attachmentId}/download`,
  );
}

export function deleteTaskAttachment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
): Promise<{ deleted: boolean; attachmentId: string }> {
  return apiRequest<{ deleted: boolean; attachmentId: string }>(
    `${base(workspaceId, projectId, taskId)}/${attachmentId}`,
    { method: 'DELETE' },
  );
}
