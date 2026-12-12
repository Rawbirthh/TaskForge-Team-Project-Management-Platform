import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import type { NotificationListQueryInput } from '../schemas/notification.schemas.js';
import { createOutboxEvent } from './outbox.service.js';

export type NotificationTypeValue =
  | 'TASK_ASSIGNED'
  | 'TASK_MENTION'
  | 'WORKSPACE_INVITATION'
  | 'TASK_WATCHED_UPDATE'
  | 'ACCESS_CHANGED'
  | 'TASK_DUE_REMINDER'
  | 'CHAT_DM_MESSAGE';

export interface NotificationActorDto {
  id: string;
  displayName: string;
}

export interface NotificationDto {
  id: string;
  recipientUserId: string;
  type: NotificationTypeValue;
  createdAt: string;
  readAt: string | null;
  actor: NotificationActorDto | null;
  workspaceId: string | null;
  projectId: string | null;
  taskId: string | null;
  commentId: string | null;
  invitationId: string | null;
  dedupeKey: string | null;
  payload: Record<string, unknown>;
}

export interface NotificationListResult {
  items: NotificationDto[];
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
  unreadCount: number;
}

export interface CreateNotificationInput {
  recipientUserId: string;
  actorUserId?: string | null;
  type: NotificationTypeValue;
  workspaceId?: string | null;
  projectId?: string | null;
  taskId?: string | null;
  commentId?: string | null;
  invitationId?: string | null;
  dedupeKey: string;
  payload: Record<string, unknown>;
}

interface NotificationRow {
  id: string;
  recipientUserId: string;
  type: NotificationTypeValue;
  createdAt: Date;
  readAt: Date | null;
  actorUserId: string | null;
  workspaceId: string | null;
  projectId: string | null;
  taskId: string | null;
  commentId: string | null;
  invitationId: string | null;
  dedupeKey: string | null;
  payload: Prisma.JsonValue;
  actor: { id: string; displayName: string } | null;
}

const notificationSelect = {
  id: true,
  recipientUserId: true,
  type: true,
  createdAt: true,
  readAt: true,
  actorUserId: true,
  workspaceId: true,
  projectId: true,
  taskId: true,
  commentId: true,
  invitationId: true,
  dedupeKey: true,
  payload: true,
  actor: { select: { id: true, displayName: true } },
} as const;

function toDto(row: NotificationRow): NotificationDto {
  return {
    id: row.id,
    recipientUserId: row.recipientUserId,
    type: row.type,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
    actor: row.actor ? { id: row.actor.id, displayName: row.actor.displayName } : null,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.taskId,
    commentId: row.commentId,
    invitationId: row.invitationId,
    dedupeKey: row.dedupeKey,
    payload:
      row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
        ? // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- Prisma JsonValue needs narrowing to record
          (row.payload as Record<string, unknown>)
        : {},
  };
}

async function countUnread(recipientUserId: string): Promise<number> {
  return prisma.notification.count({ where: { recipientUserId, readAt: null } });
}

export async function listNotifications(
  recipientUserId: string,
  query: NotificationListQueryInput,
): Promise<NotificationListResult> {
  const where: Prisma.NotificationWhereInput = {
    recipientUserId,
    ...(query.unreadOnly ? { readAt: null } : {}),
  };

  if (query.cursor) {
    const cursorRow = await prisma.notification.findFirst({
      where: { id: query.cursor, recipientUserId },
      select: { id: true, createdAt: true },
    });
    if (cursorRow) {
      where.AND = [
        {
          OR: [
            { createdAt: { lt: cursorRow.createdAt } },
            { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
          ],
        },
      ];
    }
  }

  const rows = await prisma.notification.findMany({
    where,
    select: notificationSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
  });

  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const nextCursor = hasMore ? (pageRows[pageRows.length - 1]?.id ?? null) : null;
  const unreadCount = await countUnread(recipientUserId);

  return {
    items: pageRows.map((row) => toDto(row)),
    limit: query.limit,
    nextCursor,
    hasMore,
    unreadCount,
  };
}

export async function getUnreadNotificationCount(recipientUserId: string): Promise<number> {
  return countUnread(recipientUserId);
}

export async function markNotificationRead(
  recipientUserId: string,
  notificationId: string,
): Promise<{ notification: { id: string; readAt: string }; unreadCount: number }> {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, recipientUserId },
    select: { id: true, readAt: true },
  });

  if (!existing) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
  }

  const row =
    existing.readAt !== null
      ? existing
      : await prisma.notification.update({
          where: { id: existing.id },
          data: { readAt: new Date() },
          select: { id: true, readAt: true },
        });

  return {
    notification: {
      id: row.id,
      readAt: (row.readAt ?? new Date()).toISOString(),
    },
    unreadCount: await countUnread(recipientUserId),
  };
}

export async function markAllNotificationsRead(
  recipientUserId: string,
): Promise<{ updatedCount: number; unreadCount: number }> {
  const result = await prisma.notification.updateMany({
    where: { recipientUserId, readAt: null },
    data: { readAt: new Date() },
  });

  return { updatedCount: result.count, unreadCount: 0 };
}

function normalizeInputs(inputs: CreateNotificationInput[]): CreateNotificationInput[] {
  const deduped = new Map<string, CreateNotificationInput>();
  for (const input of inputs) {
    if (!input.recipientUserId || !input.dedupeKey) continue;
    if (input.actorUserId && input.actorUserId === input.recipientUserId) continue;
    const key = `${input.recipientUserId}::${input.dedupeKey}`;
    if (!deduped.has(key)) deduped.set(key, input);
  }
  return [...deduped.values()];
}

function fanoutDedupeKey(notificationIds: string[]): string {
  const hash = createHash('sha256').update(notificationIds.slice().sort().join(',')).digest('hex');
  return `notification-fanout:${hash}`;
}

export async function createNotificationsForRecipients(
  inputs: CreateNotificationInput[],
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<NotificationDto[]> {
  const normalized = normalizeInputs(inputs);
  if (normalized.length === 0) return [];

  // createMany(skipDuplicates) gives idempotency on (recipientUserId, dedupeKey).
  // We then fetch the affected rows for realtime payloads.
  await db.notification.createMany({
    data: normalized.map((input) => ({
      recipientUserId: input.recipientUserId,
      actorUserId: input.actorUserId ?? null,
      type: input.type,
      workspaceId: input.workspaceId ?? null,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      commentId: input.commentId ?? null,
      invitationId: input.invitationId ?? null,
      dedupeKey: input.dedupeKey,
      payload: input.payload as Prisma.InputJsonValue,
    })),
    skipDuplicates: true,
  });

  const or = normalized.map((input) => ({
    recipientUserId: input.recipientUserId,
    dedupeKey: input.dedupeKey,
  }));

  const rows = await db.notification.findMany({
    where: { OR: or },
    select: notificationSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });

  // Keep only rows that correspond to this batch (same dedupe keys/recipients).
  const allowed = new Set(
    normalized.map((input) => `${input.recipientUserId}::${input.dedupeKey}`),
  );
  const dtos = rows
    .filter((row) => {
      const dedupeKey = row.dedupeKey;
      return typeof dedupeKey === 'string' && allowed.has(`${row.recipientUserId}::${dedupeKey}`);
    })
    .map((row) => toDto(row));

  // Durable fan-out: outbox row is committed with the same transaction as the
  // notification rows (or immediately when using prisma client). The API
  // outbox dispatcher publishes realtime events after commit.
  if (dtos.length > 0) {
    await createOutboxEvent(
      {
        type: 'NOTIFICATION_REALTIME_FANOUT',
        dedupeKey: fanoutDedupeKey(dtos.map((d) => d.id)),
        payload: { v: 1, notificationIds: dtos.map((d) => d.id) },
      },
      db,
    );

    // Feature 30: selected high-value notification emails (assignment/mention).
    const emailable = dtos.filter((d) => d.type === 'TASK_ASSIGNED' || d.type === 'TASK_MENTION');
    if (emailable.length > 0) {
      const recipientIds = [...new Set(emailable.map((d) => d.recipientUserId))];
      const users = await db.user.findMany({
        where: { id: { in: recipientIds } },
        select: {
          id: true,
          email: true,
          emailVerifiedAt: true,
          deactivatedAt: true,
          deletionRequestedAt: true,
          notificationPreference: true,
        },
      });
      const byId = new Map(users.map((u) => [u.id, u]));

      for (const n of emailable) {
        const user = byId.get(n.recipientUserId);
        if (!user || user.deactivatedAt || user.deletionRequestedAt || !user.emailVerifiedAt)
          continue;
        const pref = user.notificationPreference;
        const enabled =
          n.type === 'TASK_ASSIGNED'
            ? (pref?.emailTaskAssigned ?? true)
            : (pref?.emailTaskMention ?? true);
        if (!enabled) continue;

        const payload = n.payload ?? {};
        const appPath =
          n.projectId && n.taskId
            ? `/app/projects/${n.projectId}/tasks/${n.taskId}`
            : n.projectId
              ? `/app/projects/${n.projectId}`
              : '/app';
        await createOutboxEvent(
          {
            type: 'NOTIFICATION_EMAIL_SEND',
            dedupeKey: `notification-email:${n.recipientUserId}:${n.dedupeKey ?? n.id}`,
            payload: {
              v: 1,
              notificationType: n.type,
              recipientUserId: n.recipientUserId,
              recipientEmail: user.email,
              workspaceId: n.workspaceId,
              projectId: n.projectId,
              taskId: n.taskId,
              dedupeKey: `notification-email:${n.recipientUserId}:${n.dedupeKey ?? n.id}`,
              templateData: {
                ...(typeof payload.taskKey === 'string' ? { taskKey: payload.taskKey } : {}),
                ...(typeof payload.taskTitle === 'string' ? { taskTitle: payload.taskTitle } : {}),
                ...(typeof payload.projectName === 'string'
                  ? { projectName: payload.projectName }
                  : {}),
                ...(typeof payload.workspaceName === 'string'
                  ? { workspaceName: payload.workspaceName }
                  : {}),
                ...(typeof payload.actorDisplayName === 'string'
                  ? { actorDisplayName: payload.actorDisplayName }
                  : {}),
                appPath,
              },
            },
          },
          db,
        );
      }
    }
  }

  return dtos;
}
