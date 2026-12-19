import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { getActiveMembership } from './membership.service.js';
import { canRequestWorkspaceExport } from '../policies/workspace.policy.js';
import { recordWorkspaceAuditEvent } from './audit-log.service.js';
import { createOutboxEvent } from './outbox.service.js';
import { getStorageProvider } from '../storage/storage-provider.js';

const exportSelect = {
  id: true,
  workspaceId: true,
  requestedByUserId: true,
  status: true,
  format: true,
  storageProvider: true,
  objectKey: true,
  fileName: true,
  contentType: true,
  sizeBytes: true,
  errorCode: true,
  requestedAt: true,
  startedAt: true,
  completedAt: true,
  expiresAt: true,
  failedAt: true,
} as const;

type ExportRow = Prisma.WorkspaceExportGetPayload<{ select: typeof exportSelect }>;

export type WorkspaceExportDto = {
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

function toDto(row: ExportRow): WorkspaceExportDto {
  const now = Date.now();
  const expired = row.expiresAt ? row.expiresAt.getTime() <= now : false;
  const status = expired && row.status === 'READY' ? 'EXPIRED' : row.status;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    requestedByUserId: row.requestedByUserId,
    status,
    format: row.format,
    fileName: row.fileName,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    requestedAt: row.requestedAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    failedAt: row.failedAt?.toISOString() ?? null,
    errorCode: row.errorCode,
    downloadAvailable: status === 'READY' && !!row.objectKey,
  };
}

async function requireOwnerExportAccess(workspaceId: string, actorUserId: string) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  if (!canRequestWorkspaceExport(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
  return membership;
}

function signExportToken(payload: {
  exportId: string;
  workspaceId: string;
  userId: string;
  exp: number;
}): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', env.JWT_ACCESS_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyExportToken(token: string): {
  exportId: string;
  workspaceId: string;
  userId: string;
  exp: number;
} {
  const [body, sig] = token.split('.');
  if (!body || !sig)
    throw new AppError(403, 'EXPORT_TOKEN_INVALID', 'Export link is invalid or expired');
  const expected = createHmac('sha256', env.JWT_ACCESS_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError(403, 'EXPORT_TOKEN_INVALID', 'Export link is invalid or expired');
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
    exportId?: string;
    workspaceId?: string;
    userId?: string;
    exp?: number;
  };
  if (
    !payload.exportId ||
    !payload.workspaceId ||
    !payload.userId ||
    typeof payload.exp !== 'number'
  ) {
    throw new AppError(403, 'EXPORT_TOKEN_INVALID', 'Export link is invalid or expired');
  }
  if (Date.now() >= payload.exp) {
    throw new AppError(403, 'EXPORT_TOKEN_EXPIRED', 'Export link has expired');
  }
  return {
    exportId: payload.exportId,
    workspaceId: payload.workspaceId,
    userId: payload.userId,
    exp: payload.exp,
  };
}

export function buildExportObjectKey(workspaceId: string, exportId: string): string {
  const rand = randomBytes(8).toString('hex');
  return `workspace-exports/${workspaceId}/${exportId}-${rand}.json`;
}

export async function requestWorkspaceExport(input: {
  workspaceId: string;
  actorUserId: string;
  requestId?: string | null;
}): Promise<WorkspaceExportDto> {
  await requireOwnerExportAccess(input.workspaceId, input.actorUserId);

  const since = new Date(Date.now() - 60 * 60 * 1000);
  const recentCount = await prisma.workspaceExport.count({
    where: { workspaceId: input.workspaceId, requestedAt: { gte: since } },
  });
  if (recentCount >= env.WORKSPACE_EXPORT_MAX_PER_HOUR) {
    throw new AppError(
      429,
      'WORKSPACE_EXPORT_RATE_LIMITED',
      'Too many export requests. Try again later.',
    );
  }

  const exportRow = await prisma.$transaction(async (tx) => {
    const row = await tx.workspaceExport.create({
      data: {
        workspaceId: input.workspaceId,
        requestedByUserId: input.actorUserId,
        status: 'PENDING',
        format: 'JSON',
        storageProvider: env.STORAGE_PROVIDER,
      },
      select: exportSelect,
    });
    await recordWorkspaceAuditEvent(tx, {
      workspaceId: input.workspaceId,
      actorUserId: input.actorUserId,
      action: 'WORKSPACE_EXPORT_REQUESTED',
      targetType: 'WORKSPACE_EXPORT',
      targetId: row.id,
      requestId: input.requestId ?? null,
      metadata: { exportId: row.id, format: 'JSON' },
    });
    await createOutboxEvent(
      {
        type: 'WORKSPACE_EXPORT_GENERATE',
        dedupeKey: `workspace-export-generate:${row.id}`,
        payload: {
          v: 1,
          exportId: row.id,
          workspaceId: input.workspaceId,
          requestedByUserId: input.actorUserId,
        },
      },
      tx,
    );
    return row;
  });

  return toDto(exportRow);
}

export async function listWorkspaceExports(input: {
  workspaceId: string;
  actorUserId: string;
  page: number;
  limit: number;
}): Promise<{ items: WorkspaceExportDto[]; page: number; limit: number; total: number }> {
  await requireOwnerExportAccess(input.workspaceId, input.actorUserId);
  const where = { workspaceId: input.workspaceId };
  const [rows, total] = await Promise.all([
    prisma.workspaceExport.findMany({
      where,
      select: exportSelect,
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      skip: (input.page - 1) * input.limit,
      take: input.limit,
    }),
    prisma.workspaceExport.count({ where }),
  ]);
  return { items: rows.map(toDto), page: input.page, limit: input.limit, total };
}

export async function getWorkspaceExport(input: {
  workspaceId: string;
  exportId: string;
  actorUserId: string;
}): Promise<WorkspaceExportDto> {
  await requireOwnerExportAccess(input.workspaceId, input.actorUserId);
  const row = await prisma.workspaceExport.findFirst({
    where: { id: input.exportId, workspaceId: input.workspaceId },
    select: exportSelect,
  });
  if (!row) throw new AppError(404, 'EXPORT_NOT_FOUND', 'Export not found');
  return toDto(row);
}

export async function createWorkspaceExportDownload(input: {
  workspaceId: string;
  exportId: string;
  actorUserId: string;
  requestId?: string | null;
}): Promise<{ downloadUrlPath: string; expiresAt: string }> {
  await requireOwnerExportAccess(input.workspaceId, input.actorUserId);
  const row = await prisma.workspaceExport.findFirst({
    where: { id: input.exportId, workspaceId: input.workspaceId },
    select: exportSelect,
  });
  if (!row) throw new AppError(404, 'EXPORT_NOT_FOUND', 'Export not found');
  if (row.status !== 'READY' || !row.objectKey) {
    throw new AppError(409, 'EXPORT_NOT_READY', 'Export is not ready for download');
  }
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    await prisma.workspaceExport
      .update({ where: { id: row.id }, data: { status: 'EXPIRED' } })
      .catch(() => undefined);
    throw new AppError(410, 'EXPORT_EXPIRED', 'Export has expired');
  }
  const exp = Date.now() + env.WORKSPACE_EXPORT_TOKEN_TTL_SECONDS * 1000;
  const token = signExportToken({
    exportId: row.id,
    workspaceId: row.workspaceId,
    userId: input.actorUserId,
    exp,
  });
  await recordWorkspaceAuditEvent(prisma, {
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId,
    action: 'WORKSPACE_EXPORT_DOWNLOADED',
    targetType: 'WORKSPACE_EXPORT',
    targetId: row.id,
    requestId: input.requestId ?? null,
    metadata: { exportId: row.id },
  });
  return {
    downloadUrlPath: `/api/v1/workspaces/${input.workspaceId}/exports/${row.id}/download?token=${encodeURIComponent(token)}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export async function resolveWorkspaceExportDownload(input: {
  workspaceId: string;
  exportId: string;
  token: string;
}): Promise<{ fileName: string; contentType: string; stream: NodeJS.ReadableStream }> {
  const payload = verifyExportToken(input.token);
  if (payload.exportId !== input.exportId || payload.workspaceId !== input.workspaceId) {
    throw new AppError(403, 'EXPORT_TOKEN_INVALID', 'Export link is invalid or expired');
  }
  // Token was issued to an authenticated owner; re-check current owner access.
  await requireOwnerExportAccess(input.workspaceId, payload.userId);

  const row = await prisma.workspaceExport.findFirst({
    where: { id: input.exportId, workspaceId: input.workspaceId },
    select: exportSelect,
  });
  if (!row || !row.objectKey || row.status !== 'READY') {
    throw new AppError(404, 'EXPORT_NOT_FOUND', 'Export not found');
  }
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    throw new AppError(410, 'EXPORT_EXPIRED', 'Export has expired');
  }
  const storage = getStorageProvider();
  const stream = await storage.readObject(row.objectKey);
  return {
    fileName: row.fileName ?? `workspace-export-${row.workspaceId}.json`,
    contentType: row.contentType ?? 'application/json; charset=utf-8',
    stream,
  };
}

export async function markWorkspaceExportProcessing(exportId: string): Promise<boolean> {
  const updated = await prisma.workspaceExport.updateMany({
    where: { id: exportId, status: { in: ['PENDING', 'FAILED'] } },
    data: { status: 'PROCESSING', startedAt: new Date(), errorCode: null, failedAt: null },
  });
  return updated.count === 1;
}

export async function markWorkspaceExportReady(input: {
  exportId: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}): Promise<void> {
  const expiresAt = new Date(Date.now() + env.WORKSPACE_EXPORT_ARTIFACT_TTL_HOURS * 60 * 60 * 1000);
  await prisma.workspaceExport.update({
    where: { id: input.exportId },
    data: {
      status: 'READY',
      objectKey: input.objectKey,
      fileName: input.fileName,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      completedAt: new Date(),
      expiresAt,
      errorCode: null,
      failedAt: null,
    },
  });
}

export async function markWorkspaceExportFailed(
  exportId: string,
  errorCode: string,
): Promise<void> {
  await prisma.workspaceExport.updateMany({
    where: { id: exportId, status: { in: ['PENDING', 'PROCESSING'] } },
    data: { status: 'FAILED', failedAt: new Date(), errorCode: errorCode.slice(0, 100) },
  });
}

export async function getWorkspaceExportById(exportId: string) {
  return prisma.workspaceExport.findUnique({ where: { id: exportId }, select: exportSelect });
}
