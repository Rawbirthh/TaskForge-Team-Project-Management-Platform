import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { publishNotificationsCreated } from '../realtime/notification-realtime.publisher.js';
import {
  claimDueOutboxEvents,
  markOutboxEventCompleted,
  markOutboxEventFailed,
} from '../services/outbox.service.js';
import { notificationRealtimeFanoutPayloadSchema } from '../schemas/job.schemas.js';
import type { NotificationDto } from '../services/notification.service.js';

const dispatcherId = `api-notify-${randomUUID()}`;
let timer: NodeJS.Timeout | null = null;
let draining = false;

async function loadNotificationsByIds(ids: string[]): Promise<NotificationDto[]> {
  const rows = await prisma.notification.findMany({
    where: { id: { in: ids } },
    select: {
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
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });

  return rows.map((row) => ({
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
        ? (row.payload as Record<string, unknown>)
        : {},
  }));
}

export async function drainNotificationOutboxOnce(limit = env.OUTBOX_BATCH_SIZE): Promise<number> {
  if (draining) return 0;
  draining = true;
  try {
    const events = await claimDueOutboxEvents({
      types: ['NOTIFICATION_REALTIME_FANOUT'],
      limit,
      workerId: dispatcherId,
      lockTimeoutMs: env.OUTBOX_LOCK_TIMEOUT_MS,
    });

    for (const event of events) {
      try {
        const payload = notificationRealtimeFanoutPayloadSchema.parse(event.payload);
        const notifications = await loadNotificationsByIds(payload.notificationIds);
        if (notifications.length > 0) {
          await publishNotificationsCreated(notifications);
        }
        await markOutboxEventCompleted(event.id);
      } catch (error) {
        const outcome = await markOutboxEventFailed(
          { id: event.id, attempts: event.attempts, maxAttempts: event.maxAttempts },
          error,
        );
        logger.error(
          { err: error, outboxEventId: event.id, type: event.type, outcome },
          'Notification outbox event failed',
        );
      }
    }

    return events.length;
  } finally {
    draining = false;
  }
}

export function startNotificationOutboxDispatcher(): void {
  if (timer) return;
  timer = setInterval(() => {
    void drainNotificationOutboxOnce().catch((error) => {
      logger.error({ err: error }, 'Notification outbox dispatcher poll failed');
    });
  }, env.OUTBOX_POLL_MS);
  timer.unref?.();
  logger.info({ intervalMs: env.OUTBOX_POLL_MS }, 'Notification outbox dispatcher started');
}

export function stopNotificationOutboxDispatcher(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}
