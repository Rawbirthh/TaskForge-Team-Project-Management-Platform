import { Router } from 'express';
import { notificationsController } from '../controllers/notifications.controller.js';
import { requireAuth } from '../middleware/auth.js';

export const notificationsRouter = Router();

notificationsRouter.get('/', requireAuth, ...notificationsController.list);
notificationsRouter.get('/unread-count', requireAuth, ...notificationsController.unreadCount);
notificationsRouter.patch(
  '/:notificationId/read',
  requireAuth,
  ...notificationsController.markRead,
);
notificationsRouter.post('/read-all', requireAuth, ...notificationsController.markAllRead);
