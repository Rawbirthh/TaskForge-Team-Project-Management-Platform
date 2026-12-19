import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { verifyPassword } from '../lib/password.js';
import { getActiveMembership } from './membership.service.js';
import { recordWorkspaceAuditEvent } from './audit-log.service.js';
import { canManageWorkspaceLifecycle } from '../policies/workspace.policy.js';
import { createOutboxEvent } from './outbox.service.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

export type WorkspaceLifecycleStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETION_PENDING';

export type WorkspaceLifecycleDto = {
  workspaceId: string;
  status: WorkspaceLifecycleStatus;
  archivedAt: string | null;
  archivedByUserId: string | null;
  deletionRequestedAt: string | null;
  deletionRequestedByUserId: string | null;
  deletionConfirmedAt: string | null;
  deletionScheduledFor: string | null;
  deletionCancelledAt: string | null;
};

const lifecycleSelect = {
  id: true,
  name: true,
  slug: true,
  archivedAt: true,
  archivedByUserId: true,
  deletionRequestedAt: true,
  deletionRequestedByUserId: true,
  deletionConfirmedAt: true,
  deletionScheduledFor: true,
  deletionCancelledAt: true,
} as const;

type WorkspaceLifecycleRow = Prisma.WorkspaceGetPayload<{ select: typeof lifecycleSelect }>;

function toDto(row: WorkspaceLifecycleRow): WorkspaceLifecycleDto {
  const status: WorkspaceLifecycleStatus = row.deletionRequestedAt
    ? 'DELETION_PENDING'
    : row.archivedAt
      ? 'ARCHIVED'
      : 'ACTIVE';
  return {
    workspaceId: row.id,
    status,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    archivedByUserId: row.archivedByUserId ?? null,
    deletionRequestedAt: row.deletionRequestedAt?.toISOString() ?? null,
    deletionRequestedByUserId: row.deletionRequestedByUserId ?? null,
    deletionConfirmedAt: row.deletionConfirmedAt?.toISOString() ?? null,
    deletionScheduledFor: row.deletionScheduledFor?.toISOString() ?? null,
    deletionCancelledAt: row.deletionCancelledAt?.toISOString() ?? null,
  };
}

async function lockWorkspace(tx: Prisma.TransactionClient, workspaceId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId} FOR UPDATE`;
}

async function getWorkspaceOr404(
  db: DbClient,
  workspaceId: string,
): Promise<WorkspaceLifecycleRow> {
  const row = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: lifecycleSelect,
  });
  if (!row) throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
  return row;
}

async function requireOwner(workspaceId: string, actorUserId: string) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  if (!canManageWorkspaceLifecycle(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
  return membership;
}

async function assertPassword(actorUserId: string, currentPassword: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { passwordHash: true },
  });
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid session');
  const ok = await verifyPassword(user.passwordHash, currentPassword);
  if (!ok) throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
}

function assertSlugConfirmation(workspaceSlugActual: string, provided: string): void {
  if (provided.trim() !== workspaceSlugActual) {
    throw new AppError(
      400,
      'WORKSPACE_SLUG_MISMATCH',
      'Workspace slug confirmation does not match',
    );
  }
}

export async function getWorkspaceLifecycle(input: {
  workspaceId: string;
  actorUserId: string;
}): Promise<WorkspaceLifecycleDto> {
  await getActiveMembership(input.workspaceId, input.actorUserId);
  const row = await getWorkspaceOr404(prisma, input.workspaceId);
  return toDto(row);
}

export async function assertWorkspaceWritable(
  workspaceId: string,
  db: DbClient = prisma,
): Promise<void> {
  const row = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { archivedAt: true, deletionRequestedAt: true },
  });
  if (!row) throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
  if (row.deletionRequestedAt) {
    throw new AppError(
      409,
      'WORKSPACE_DELETION_PENDING',
      'Workspace is pending deletion and read-only',
    );
  }
  if (row.archivedAt) {
    throw new AppError(409, 'WORKSPACE_ARCHIVED', 'Workspace is archived and read-only');
  }
}

export async function archiveWorkspace(input: {
  workspaceId: string;
  actorUserId: string;
  requestId?: string | null;
}): Promise<WorkspaceLifecycleDto> {
  await requireOwner(input.workspaceId, input.actorUserId);
  return prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const row = await getWorkspaceOr404(tx, input.workspaceId);
    if (row.deletionRequestedAt) {
      throw new AppError(409, 'WORKSPACE_DELETION_PENDING', 'Workspace is pending deletion');
    }
    if (row.archivedAt) {
      throw new AppError(409, 'WORKSPACE_ALREADY_ARCHIVED', 'Workspace is already archived');
    }
    const updated = await tx.workspace.update({
      where: { id: input.workspaceId },
      data: { archivedAt: new Date(), archivedByUserId: input.actorUserId },
      select: lifecycleSelect,
    });
    await recordWorkspaceAuditEvent(tx, {
      workspaceId: input.workspaceId,
      actorUserId: input.actorUserId,
      action: 'WORKSPACE_ARCHIVE_REQUESTED',
      targetType: 'WORKSPACE',
      targetId: input.workspaceId,
      requestId: input.requestId ?? null,
      metadata: { archivedAt: updated.archivedAt?.toISOString() ?? null },
    });
    return toDto(updated);
  });
}

export async function unarchiveWorkspace(input: {
  workspaceId: string;
  actorUserId: string;
  requestId?: string | null;
}): Promise<WorkspaceLifecycleDto> {
  await requireOwner(input.workspaceId, input.actorUserId);
  return prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const row = await getWorkspaceOr404(tx, input.workspaceId);
    if (row.deletionRequestedAt) {
      throw new AppError(409, 'WORKSPACE_DELETION_PENDING', 'Workspace is pending deletion');
    }
    if (!row.archivedAt) {
      throw new AppError(409, 'WORKSPACE_NOT_ARCHIVED', 'Workspace is not archived');
    }
    const updated = await tx.workspace.update({
      where: { id: input.workspaceId },
      data: { archivedAt: null, archivedByUserId: null },
      select: lifecycleSelect,
    });
    await recordWorkspaceAuditEvent(tx, {
      workspaceId: input.workspaceId,
      actorUserId: input.actorUserId,
      action: 'WORKSPACE_UNARCHIVED',
      targetType: 'WORKSPACE',
      targetId: input.workspaceId,
      requestId: input.requestId ?? null,
      metadata: {},
    });
    return toDto(updated);
  });
}

export async function requestWorkspaceDeletion(input: {
  workspaceId: string;
  actorUserId: string;
  currentPassword: string;
  workspaceSlug: string;
  requestId?: string | null;
}): Promise<WorkspaceLifecycleDto> {
  await requireOwner(input.workspaceId, input.actorUserId);
  await assertPassword(input.actorUserId, input.currentPassword);
  return prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const row = await getWorkspaceOr404(tx, input.workspaceId);
    assertSlugConfirmation(row.slug, input.workspaceSlug);
    if (row.deletionRequestedAt) {
      throw new AppError(
        409,
        'WORKSPACE_DELETION_ALREADY_PENDING',
        'Workspace deletion is already pending',
      );
    }
    const now = new Date();
    const scheduledFor = new Date(
      now.getTime() + env.WORKSPACE_DELETION_DELAY_DAYS * 24 * 60 * 60 * 1000,
    );
    const updated = await tx.workspace.update({
      where: { id: input.workspaceId },
      data: {
        archivedAt: row.archivedAt ?? now,
        archivedByUserId: row.archivedByUserId ?? input.actorUserId,
        deletionRequestedAt: now,
        deletionRequestedByUserId: input.actorUserId,
        deletionConfirmedAt: now,
        deletionScheduledFor: scheduledFor,
        deletionCancelledAt: null,
      },
      select: lifecycleSelect,
    });
    await recordWorkspaceAuditEvent(tx, {
      workspaceId: input.workspaceId,
      actorUserId: input.actorUserId,
      action: 'WORKSPACE_DELETION_REQUESTED',
      targetType: 'WORKSPACE',
      targetId: input.workspaceId,
      requestId: input.requestId ?? null,
      metadata: {
        scheduledFor: scheduledFor.toISOString(),
        delayDays: env.WORKSPACE_DELETION_DELAY_DAYS,
      },
    });
    await createOutboxEvent(
      {
        type: 'WORKSPACE_DELETION_FINALIZE',
        dedupeKey: `workspace-deletion-finalize:${input.workspaceId}:${scheduledFor.toISOString()}`,
        payload: {
          v: 1,
          workspaceId: input.workspaceId,
          scheduledFor: scheduledFor.toISOString(),
          trigger: 'SCHEDULED',
        },
        availableAt: scheduledFor,
      },
      tx,
    );
    return toDto(updated);
  });
}

export async function cancelWorkspaceDeletion(input: {
  workspaceId: string;
  actorUserId: string;
  currentPassword: string;
  workspaceSlug: string;
  requestId?: string | null;
}): Promise<WorkspaceLifecycleDto> {
  await requireOwner(input.workspaceId, input.actorUserId);
  await assertPassword(input.actorUserId, input.currentPassword);
  return prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const row = await getWorkspaceOr404(tx, input.workspaceId);
    assertSlugConfirmation(row.slug, input.workspaceSlug);
    if (!row.deletionRequestedAt) {
      throw new AppError(
        409,
        'WORKSPACE_DELETION_NOT_PENDING',
        'Workspace deletion is not pending',
      );
    }
    if (row.deletionScheduledFor && row.deletionScheduledFor <= new Date()) {
      // Finalizer may be running; still allow cancel if not deleted yet, but surface conflict if lock race.
    }
    const updated = await tx.workspace.update({
      where: { id: input.workspaceId },
      data: {
        deletionRequestedAt: null,
        deletionRequestedByUserId: null,
        deletionConfirmedAt: null,
        deletionScheduledFor: null,
        deletionCancelledAt: new Date(),
        // Keep archived state (safe default per spec).
      },
      select: lifecycleSelect,
    });
    await recordWorkspaceAuditEvent(tx, {
      workspaceId: input.workspaceId,
      actorUserId: input.actorUserId,
      action: 'WORKSPACE_DELETION_CANCELLED',
      targetType: 'WORKSPACE',
      targetId: input.workspaceId,
      requestId: input.requestId ?? null,
      metadata: { cancelledAt: new Date().toISOString() },
    });
    return toDto(updated);
  });
}

export async function finalizeWorkspaceDeletion(input: {
  workspaceId: string;
  scheduledForIso: string;
}): Promise<{ deleted: boolean; reason?: string }> {
  // Worker calls this after storage cleanup.
  return prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId).catch(() => undefined);
    const row = await tx.workspace.findUnique({
      where: { id: input.workspaceId },
      select: lifecycleSelect,
    });
    if (!row) return { deleted: false, reason: 'not_found' };
    if (!row.deletionRequestedAt || !row.deletionScheduledFor)
      return { deleted: false, reason: 'not_pending' };
    if (row.deletionScheduledFor.toISOString() !== input.scheduledForIso) {
      return { deleted: false, reason: 'schedule_mismatch' };
    }
    if (row.deletionScheduledFor > new Date()) return { deleted: false, reason: 'not_due' };

    await recordWorkspaceAuditEvent(tx, {
      workspaceId: row.id,
      actorUserId: row.deletionRequestedByUserId,
      action: 'WORKSPACE_DELETION_FINALIZED',
      targetType: 'WORKSPACE',
      targetId: row.id,
      requestId: null,
      metadata: {
        scheduledFor: row.deletionScheduledFor.toISOString(),
        finalizedAt: new Date().toISOString(),
      },
    });

    await tx.workspace.delete({ where: { id: row.id } });
    return { deleted: true };
  });
}
