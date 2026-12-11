import type {
  Prisma,
  WorkspaceAuditAction,
  WorkspaceAuditTargetType,
} from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { canViewWorkspaceAuditLog } from '../policies/workspace.policy.js';
import { getActiveMembership } from './membership.service.js';
import type { AuditLogListQueryInput } from '../schemas/audit-log.schemas.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

export type AuditMetadata = Prisma.InputJsonValue;

export interface RecordWorkspaceAuditEventInput {
  workspaceId: string;
  actorUserId: string | null;
  action: WorkspaceAuditAction;
  targetType: WorkspaceAuditTargetType;
  targetId?: string | null;
  requestId?: string | null;
  metadata?: AuditMetadata;
}

const auditSelect = {
  id: true,
  workspaceId: true,
  actorUserId: true,
  actorDisplayName: true,
  action: true,
  targetType: true,
  targetId: true,
  requestId: true,
  metadata: true,
  createdAt: true,
  actor: { select: { id: true, displayName: true } },
} satisfies Prisma.WorkspaceAuditLogSelect;

export type WorkspaceAuditLogDto = {
  id: string;
  workspaceId: string;
  action: WorkspaceAuditAction;
  actor: { id: string; displayName: string } | null;
  actorDisplayName: string | null;
  targetType: WorkspaceAuditTargetType;
  targetId: string | null;
  requestId: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: string;
};

function toDto(
  row: Prisma.WorkspaceAuditLogGetPayload<{ select: typeof auditSelect }>,
): WorkspaceAuditLogDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    action: row.action,
    actor: row.actor ? { id: row.actor.id, displayName: row.actor.displayName } : null,
    actorDisplayName: row.actorDisplayName ?? row.actor?.displayName ?? null,
    targetType: row.targetType,
    targetId: row.targetId ?? null,
    requestId: row.requestId ?? null,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const safeLocal = local && local.length > 0 ? `${local[0]}***` : '***';
  return `${safeLocal}@${domain}`;
}

async function resolveActorDisplayName(
  db: DbClient,
  actorUserId: string | null,
): Promise<string | null> {
  if (!actorUserId) return null;
  const user = await db.user.findUnique({
    where: { id: actorUserId },
    select: { displayName: true },
  });
  return user?.displayName ?? null;
}

export async function recordWorkspaceAuditEvent(
  db: DbClient,
  input: RecordWorkspaceAuditEventInput,
): Promise<void> {
  const actorDisplayName = await resolveActorDisplayName(db, input.actorUserId);
  await db.workspaceAuditLog.create({
    data: {
      workspaceId: input.workspaceId,
      actorUserId: input.actorUserId,
      actorDisplayName,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      requestId: input.requestId ?? null,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });
}

export async function listWorkspaceAuditLogs(input: {
  workspaceId: string;
  actorUserId: string;
  requestId?: string | null;
  query: AuditLogListQueryInput;
}): Promise<{ items: WorkspaceAuditLogDto[]; page: number; limit: number; total: number }> {
  const actor = await getActiveMembership(input.workspaceId, input.actorUserId);
  if (!canViewWorkspaceAuditLog(actor.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  const q = input.query.q?.trim();
  const where: Prisma.WorkspaceAuditLogWhereInput = {
    workspaceId: input.workspaceId,
    ...(input.query.action ? { action: input.query.action } : {}),
    ...(input.query.actorUserId ? { actorUserId: input.query.actorUserId } : {}),
    ...(input.query.targetType ? { targetType: input.query.targetType } : {}),
    ...(input.query.targetId ? { targetId: input.query.targetId } : {}),
    ...(input.query.dateFrom || input.query.dateTo
      ? {
          createdAt: {
            ...(input.query.dateFrom ? { gte: input.query.dateFrom } : {}),
            ...(input.query.dateTo ? { lte: input.query.dateTo } : {}),
          },
        }
      : {}),
    ...(q
      ? {
          OR: [
            { targetId: { contains: q } },
            { requestId: { contains: q } },
            { actorDisplayName: { contains: q } },
            { actor: { is: { displayName: { contains: q } } } },
          ],
        }
      : {}),
  };

  const skip = (input.query.page - 1) * input.query.limit;
  const [rows, total] = await Promise.all([
    prisma.workspaceAuditLog.findMany({
      where,
      select: auditSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: input.query.limit,
    }),
    prisma.workspaceAuditLog.count({ where }),
  ]);

  // Record audit-log view after successful authorized query (Refinement 5).
  await recordWorkspaceAuditEvent(prisma, {
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId,
    action: 'AUDIT_LOG_VIEWED',
    targetType: 'WORKSPACE_AUDIT_LOG',
    targetId: input.workspaceId,
    requestId: input.requestId ?? null,
    metadata: {
      page: input.query.page,
      limit: input.query.limit,
      resultCount: rows.length,
      total,
      filters: {
        action: input.query.action ?? null,
        actorUserId: input.query.actorUserId ?? null,
        targetType: input.query.targetType ?? null,
        targetId: input.query.targetId ?? null,
        hasDateFrom: Boolean(input.query.dateFrom),
        hasDateTo: Boolean(input.query.dateTo),
        hasQ: Boolean(q),
      },
    },
  });

  return { items: rows.map(toDto), page: input.query.page, limit: input.query.limit, total };
}
