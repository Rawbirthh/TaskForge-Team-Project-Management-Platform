import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { getRequestId } from '../lib/request-id.js';
import { requireAuth } from '../middleware/auth.js';
import { chatController } from '../controllers/chat.controller.js';

const chatWriteRateLimiter = rateLimit({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  handler: (req, res) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Try again later.',
        requestId: getRequestId(req),
      },
    });
  },
});

export const chatRouter = Router({ mergeParams: true });

chatRouter.get('/conversations', requireAuth, ...chatController.listConversations);
chatRouter.post('/dm', chatWriteRateLimiter, requireAuth, ...chatController.createDm);
chatRouter.get(
  '/conversations/:conversationId/messages',
  requireAuth,
  ...chatController.listMessages,
);
chatRouter.post(
  '/conversations/:conversationId/messages',
  chatWriteRateLimiter,
  requireAuth,
  ...chatController.sendMessage,
);
chatRouter.patch(
  '/conversations/:conversationId/messages/:messageId',
  chatWriteRateLimiter,
  requireAuth,
  ...chatController.editMessage,
);
chatRouter.delete(
  '/conversations/:conversationId/messages/:messageId',
  chatWriteRateLimiter,
  requireAuth,
  ...chatController.deleteMessage,
);
