import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { canWriteTaskAccess } from '../policies/workspace.policy.js';
import { assertProjectNotArchived, resolveProjectAccess } from './project-access.js';
import { getStorageProvider, verifyStorageToken } from '../storage/storage-provider.js';
import { isAllowedFileNameForContentType } from '../schemas/task-attachment.schemas.js';
import type {
  InitAttachmentUploadInput,
  TaskAttachmentListQueryInput,
} from '../schemas/task-attachment.schemas.js';
import { recordTaskActivity } from './task-activity.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';

const attachmentSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  taskId: true,
  uploadedByUserId: true,
  uploadedBy: { select: { id: true, displayName: true } },
  storageProvider: true,
  objectKey: true,
  fileName: true,
  contentType: true,
  sizeBytes: true,
  checksumSha256: true,
  status: true,
  uploadedAt: true,
  confirmedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type AttachmentRow = {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string;
  uploadedByUserId: string;
  uploadedBy: { id: string; displayName: string };
  storageProvider: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string | null;
  status: 'PENDING' | 'ACTIVE';
  uploadedAt: Date;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface TaskAttachmentDto {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string;
  uploadedBy: { id: string; displayName: string };
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING' | 'ACTIVE';
  uploadedAt: string;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toDto(row: AttachmentRow): TaskAttachmentDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.taskId,
    uploadedBy: row.uploadedBy,
    fileName: row.fileName,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    status: row.status,
    uploadedAt: row.uploadedAt.toISOString(),
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function sanitizeDownloadName(name: string): string {
  return name.replace(/[\r\n"\\]/g, '_').slice(0, 255) || 'download';
}

async function resolveTaskForAccess(
  workspaceId: string,
  projectId: string,
  taskId: string,
  userId: string,
) {
  const access = await resolveProjectAccess(workspaceId, projectId, userId);
  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, archivedAt: true, projectId: true, workspaceId: true },
  });
  if (!task) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  return { access, task };
}

function assertTaskNotArchived(task: { archivedAt: Date | null }) {
  if (task.archivedAt) {
    throw new AppError(
      409,
      'TASK_ARCHIVED',
      'Archived tasks cannot be modified. Restore the task first.',
    );
  }
}

function canWrite(access: {
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' | null;
  isCreatorWithoutRow: boolean;
}) {
  return canWriteTaskAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow);
}

function buildLocalUploadUrl(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  token: string,
): string {
  return `/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments/${attachmentId}/upload-content?token=${encodeURIComponent(token)}`;
}

function buildLocalDownloadUrl(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  token: string,
): string {
  return `/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments/${attachmentId}/content?token=${encodeURIComponent(token)}`;
}

export async function listTaskAttachments(
  workspaceId: string,
  projectId: string,
  taskId: string,
  userId: string,
  query: TaskAttachmentListQueryInput,
) {
  const { task } = await resolveTaskForAccess(workspaceId, projectId, taskId, userId);
  // resolveProjectAccess already enforces read access (404 when not allowed).

  const where = {
    taskId: task.id,
    projectId,
    workspaceId,
    status: 'ACTIVE' as const,
  };

  const [total, rows] = await prisma.$transaction([
    prisma.taskAttachment.count({ where }),
    prisma.taskAttachment.findMany({
      where,
      select: attachmentSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    items: rows.map(toDto),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
  };
}

export async function initTaskAttachmentUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  userId: string,
  input: InitAttachmentUploadInput,
) {
  const { access, task } = await resolveTaskForAccess(workspaceId, projectId, taskId, userId);
  await assertWorkspaceWritable(workspaceId);
  if (!canWrite(access)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to upload attachments');
  }
  assertProjectNotArchived(access);
  assertTaskNotArchived(task);

  if (input.sizeBytes > env.ATTACHMENT_MAX_BYTES) {
    throw new AppError(
      400,
      'ATTACHMENT_TOO_LARGE',
      `File exceeds maximum size of ${env.ATTACHMENT_MAX_BYTES} bytes`,
    );
  }
  if (!isAllowedFileNameForContentType(input.fileName, input.contentType)) {
    throw new AppError(
      400,
      'ATTACHMENT_TYPE_NOT_ALLOWED',
      'File extension does not match content type',
    );
  }

  const storage = getStorageProvider();
  await storage.ensureReady();

  const attachment = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${task.id} FOR UPDATE`;

    const activeOrPendingCount = await tx.taskAttachment.count({
      where: {
        taskId: task.id,
        projectId,
        workspaceId,
        status: { in: ['PENDING', 'ACTIVE'] },
      },
    });
    if (activeOrPendingCount >= env.ATTACHMENT_MAX_PER_TASK) {
      throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED', 'Attachment limit reached for this task');
    }

    const attachmentId = randomUUID().replace(/-/g, '').slice(0, 24);
    const objectKey = storage.buildObjectKey({
      workspaceId,
      projectId,
      taskId: task.id,
      attachmentId,
    });

    return tx.taskAttachment.create({
      data: {
        id: attachmentId,
        workspaceId,
        projectId,
        taskId: task.id,
        uploadedByUserId: userId,
        storageProvider: storage.name,
        objectKey,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        checksumSha256: input.checksumSha256 ?? null,
        status: 'PENDING',
      },
      select: attachmentSelect,
    });
  });

  const upload = await storage.getUploadUrl({
    objectKey: attachment.objectKey,
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
    attachmentId: attachment.id,
  });

  const url = buildLocalUploadUrl(workspaceId, projectId, task.id, attachment.id, upload.token);

  return {
    attachment: toDto(attachment),
    upload: {
      method: upload.method,
      url,
      headers: upload.headers,
      expiresAt: upload.expiresAt,
    },
  };
}

async function getScopedAttachment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  userId: string,
) {
  const { access, task } = await resolveTaskForAccess(workspaceId, projectId, taskId, userId);
  const attachment = await prisma.taskAttachment.findFirst({
    where: { id: attachmentId, taskId: task.id, projectId, workspaceId },
    select: attachmentSelect,
  });
  if (!attachment) throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found');
  return { access, task, attachment };
}

export async function uploadTaskAttachmentContent(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  userId: string,
  token: string,
  body: NodeJS.ReadableStream,
) {
  const { access, task, attachment } = await getScopedAttachment(
    workspaceId,
    projectId,
    taskId,
    attachmentId,
    userId,
  );
  if (!canWrite(access)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to upload attachments');
  }
  assertProjectNotArchived(access);
  assertTaskNotArchived(task);
  if (attachment.status !== 'PENDING') {
    throw new AppError(409, 'ATTACHMENT_NOT_PENDING', 'Attachment upload is not pending');
  }

  const payload = verifyStorageToken(token, 'upload');
  if (payload.aid !== attachment.id || payload.key !== attachment.objectKey) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }

  const storage = getStorageProvider();
  await storage.ensureReady();
  await storage.writeObject(attachment.objectKey, body, attachment.sizeBytes);
}

export async function confirmTaskAttachment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  userId: string,
) {
  const { access, task, attachment } = await getScopedAttachment(
    workspaceId,
    projectId,
    taskId,
    attachmentId,
    userId,
  );
  await assertWorkspaceWritable(workspaceId);
  if (!canWrite(access)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to confirm attachments');
  }
  assertProjectNotArchived(access);
  assertTaskNotArchived(task);

  if (attachment.status === 'ACTIVE') {
    return { attachment: toDto(attachment) };
  }
  if (attachment.status !== 'PENDING') {
    throw new AppError(409, 'ATTACHMENT_NOT_PENDING', 'Attachment upload is not pending');
  }

  const storage = getStorageProvider();
  const head = await storage.headObject(attachment.objectKey);
  if (!head.exists) {
    throw new AppError(
      409,
      'ATTACHMENT_METADATA_MISMATCH',
      'Uploaded file was not found in storage',
    );
  }
  if (head.sizeBytes !== attachment.sizeBytes) {
    throw new AppError(
      409,
      'ATTACHMENT_METADATA_MISMATCH',
      'Uploaded file size does not match expected metadata',
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.taskAttachment.update({
      where: { id: attachment.id },
      data: { status: 'ACTIVE', confirmedAt: new Date() },
      select: attachmentSelect,
    });

    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      taskId,
      actorUserId: userId,
      eventType: 'TASK_ATTACHMENT_ADDED',
      metadata: {
        attachmentId: row.id,
        fileName: row.fileName,
        contentType: row.contentType,
        sizeBytes: row.sizeBytes,
      },
    });

    return row;
  });

  return { attachment: toDto(updated) };
}

export async function getTaskAttachmentDownload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  userId: string,
) {
  const { task, attachment } = await getScopedAttachment(
    workspaceId,
    projectId,
    taskId,
    attachmentId,
    userId,
  );
  void task;
  // resolveProjectAccess already enforces read access.
  if (attachment.status !== 'ACTIVE') {
    throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found');
  }

  const storage = getStorageProvider();
  const dl = await storage.getDownloadUrl({
    objectKey: attachment.objectKey,
    fileName: attachment.fileName,
    contentType: attachment.contentType,
    attachmentId: attachment.id,
  });
  const url = buildLocalDownloadUrl(workspaceId, projectId, taskId, attachment.id, dl.token);
  return {
    download: {
      method: dl.method,
      url,
      expiresAt: dl.expiresAt,
    },
  };
}

export async function getTaskAttachmentContent(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  token: string,
) {
  // Signed short-lived token is the capability for local download URL.
  // We still scope by path IDs + DB record + ACTIVE status.
  const payload = verifyStorageToken(token, 'download');
  if (payload.aid !== attachmentId) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }

  const attachment = await prisma.taskAttachment.findFirst({
    where: { id: attachmentId, taskId, projectId, workspaceId, status: 'ACTIVE' },
    select: attachmentSelect,
  });
  if (!attachment) throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found');
  if (payload.key !== attachment.objectKey) {
    throw new AppError(403, 'ATTACHMENT_TOKEN_INVALID', 'Attachment link is invalid or expired');
  }

  const storage = getStorageProvider();
  const stream = await storage.readObject(attachment.objectKey);
  return {
    stream,
    fileName: sanitizeDownloadName(attachment.fileName),
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
  };
}

export async function deleteTaskAttachment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  attachmentId: string,
  userId: string,
) {
  const { access, task, attachment } = await getScopedAttachment(
    workspaceId,
    projectId,
    taskId,
    attachmentId,
    userId,
  );
  await assertWorkspaceWritable(workspaceId);
  if (!canWrite(access)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to delete attachments');
  }
  assertProjectNotArchived(access);
  assertTaskNotArchived(task);

  const storage = getStorageProvider();
  await storage.deleteObject(attachment.objectKey);

  await prisma.$transaction(async (tx) => {
    await tx.taskAttachment.delete({ where: { id: attachment.id } });
    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      taskId,
      actorUserId: userId,
      eventType: 'TASK_ATTACHMENT_REMOVED',
      metadata: {
        attachmentId: attachment.id,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
      },
    });
  });

  return { deleted: true, attachmentId: attachment.id };
}

export async function cleanupStalePendingAttachments(): Promise<{ deleted: number }> {
  const cutoff = new Date(Date.now() - env.ATTACHMENT_PENDING_CLEANUP_MINUTES * 60_000);
  const stale = await prisma.taskAttachment.findMany({
    where: { status: 'PENDING', createdAt: { lt: cutoff } },
    select: { id: true, objectKey: true },
    take: 100,
  });
  let deleted = 0;
  const storage = getStorageProvider();
  for (const row of stale) {
    await storage.deleteObject(row.objectKey);
    await prisma.taskAttachment.deleteMany({ where: { id: row.id, status: 'PENDING' } });
    deleted++;
  }
  return { deleted };
}
