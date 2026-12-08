import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { getRealtimeServer } from './realtime-server.js';
import { userRoom } from './realtime-rooms.js';
import {
  notificationCreatedPayloadSchema,
  notificationUnreadCountPayloadSchema,
} from './realtime.schemas.js';
import type { NotificationUnreadCountPayload } from './realtime.types.js';
import type { NotificationDto } from '../services/notification.service.js';

/**
 * Publishes committed notification rows to recipient user rooms.
 *
 * Safety:
 * - Call only AFTER DB commit.
 * - No-op when realtime disabled/uninitialized.
 * - Emits only to server-managed user rooms (never workspace/project/global rooms).
 * - Payload is server-derived and validated; no comment body/tokens/secrets.
 * - Emit failures are logged and do not throw (REST remains source of truth).
 */
export function publishUnreadCountChanged(recipientUserId: string, unreadCount: number): void {
  const io = getRealtimeServer();
  if (!io) return;
  const payload: NotificationUnreadCountPayload = { v: 1, recipientUserId, unreadCount };
  const parsed = notificationUnreadCountPayloadSchema.safeParse(payload);
  if (!parsed.success) return;
  try {
    io.to(userRoom(recipientUserId)).emit('notification:unread-count', parsed.data);
  } catch (error) {
    logger.error(
      { err: error, event: 'notification:unread-count', recipientUserId },
      'Failed to publish realtime unread count event',
    );
  }
}

export async function publishNotificationsCreated(notifications: NotificationDto[]): Promise<void> {
  const io = getRealtimeServer();
  if (!io || notifications.length === 0) return;

  const recipientIds = [...new Set(notifications.map((n) => n.recipientUserId))];

  for (const notification of notifications) {
    const payload = {
      v: 1 as const,
      notificationId: notification.id,
      recipientUserId: notification.recipientUserId,
      type: notification.type,
      createdAt: notification.createdAt,
      ...(notification.workspaceId ? { workspaceId: notification.workspaceId } : {}),
      ...(notification.projectId ? { projectId: notification.projectId } : {}),
      ...(notification.taskId ? { taskId: notification.taskId } : {}),
      ...(notification.commentId ? { commentId: notification.commentId } : {}),
      ...(notification.invitationId ? { invitationId: notification.invitationId } : {}),
    };

    const parsed = notificationCreatedPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      logger.error(
        {
          event: 'notification:created',
          notificationId: notification.id,
          recipientUserId: notification.recipientUserId,
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            code: issue.code,
          })),
        },
        'Skipped realtime notification event: invalid payload',
      );
      continue;
    }

    try {
      io.to(userRoom(notification.recipientUserId)).emit('notification:created', parsed.data);
    } catch (error) {
      logger.error(
        {
          err: error,
          event: 'notification:created',
          notificationId: notification.id,
          recipientUserId: notification.recipientUserId,
        },
        'Failed to publish realtime notification event',
      );
    }
  }

  await Promise.all(
    recipientIds.map(async (recipientUserId) => {
      try {
        const unreadCount = await prisma.notification.count({
          where: { recipientUserId, readAt: null },
        });
        const payload: NotificationUnreadCountPayload = { v: 1, recipientUserId, unreadCount };
        const parsed = notificationUnreadCountPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        io.to(userRoom(recipientUserId)).emit('notification:unread-count', parsed.data);
      } catch (error) {
        logger.error(
          { err: error, event: 'notification:unread-count', recipientUserId },
          'Failed to publish realtime unread count event',
        );
      }
    }),
  );
}
