import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  emptyNotificationBodySchema,
  notificationIdParamsSchema,
  notificationListQuerySchema,
} from '../schemas/notification.schemas.js';
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notification.service.js';
import { publishUnreadCountChanged } from '../realtime/notification-realtime.publisher.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

type NotificationParams = { notificationId: string };

export const notificationsController = {
  list: [
    validate({ query: notificationListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const query = getValidated<ReturnType<typeof notificationListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listNotifications(userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  unreadCount: [
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const unreadCount = await getUnreadNotificationCount(userId);
        res.status(200).json({ data: { unreadCount } });
      } catch (error) {
        next(error);
      }
    },
  ],

  markRead: [
    validate({ params: notificationIdParamsSchema, body: emptyNotificationBodySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<NotificationParams>(req, 'params');
        const result = await markNotificationRead(userId, params.notificationId);
        publishUnreadCountChanged(userId, result.unreadCount);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  markAllRead: [
    validate({ body: emptyNotificationBodySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const result = await markAllNotificationsRead(userId);
        publishUnreadCountChanged(userId, result.unreadCount);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
