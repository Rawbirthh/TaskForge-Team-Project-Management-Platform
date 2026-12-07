export type TaskAttachmentStatus = 'PENDING' | 'ACTIVE';

export interface TaskAttachment {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string;
  uploadedBy: { id: string; displayName: string };
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: TaskAttachmentStatus;
  uploadedAt: string;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAttachmentListResponse {
  items: TaskAttachment[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface InitAttachmentUploadResponse {
  attachment: TaskAttachment;
  upload: {
    method: 'PUT';
    url: string;
    headers: Record<string, string>;
    expiresAt: string;
  };
}
