import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { getRequestId } from '../lib/request-id.js';
import { taskController } from '../controllers/task.controller.js';
import { taskCommentController } from '../controllers/task-comment.controller.js';
import { taskAttachmentController } from '../controllers/task-attachment.controller.js';
import { taskActivityController } from '../controllers/task-activity.controller.js';
import { taskWatcherController } from '../controllers/task-watcher.controller.js';
import { taskChecklistController } from '../controllers/task-checklist.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { taskDependenciesRouter } from './task-dependencies.routes.js';

const uploadSigningRateLimiter = rateLimit({
  windowMs: env.UPLOAD_SIGNING_RATE_LIMIT_WINDOW_MS,
  limit: env.UPLOAD_SIGNING_RATE_LIMIT_MAX,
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

export const tasksRouter = Router({ mergeParams: true });

tasksRouter.get('/', requireAuth, ...taskController.list);
tasksRouter.get('/:taskId', requireAuth, ...taskController.get);
tasksRouter.get('/:taskId/subtasks', requireAuth, ...taskController.listSubtasks);
tasksRouter.get('/:taskId/activity', requireAuth, ...taskActivityController.list);
tasksRouter.get('/:taskId/watchers', requireAuth, ...taskWatcherController.list);
tasksRouter.post('/:taskId/watch', requireAuth, ...taskWatcherController.watch);
tasksRouter.delete('/:taskId/watch', requireAuth, ...taskWatcherController.unwatch);
tasksRouter.use('/:taskId/dependencies', taskDependenciesRouter);
tasksRouter.get('/:taskId/checklist', requireAuth, ...taskChecklistController.list);
tasksRouter.post('/:taskId/checklist-items', requireAuth, ...taskChecklistController.create);
tasksRouter.patch(
  '/:taskId/checklist-items/:itemId',
  requireAuth,
  ...taskChecklistController.update,
);
tasksRouter.post(
  '/:taskId/checklist-items/reorder',
  requireAuth,
  ...taskChecklistController.reorder,
);
tasksRouter.delete(
  '/:taskId/checklist-items/:itemId',
  requireAuth,
  ...taskChecklistController.remove,
);
tasksRouter.get('/:taskId/comments', requireAuth, ...taskCommentController.list);
tasksRouter.get(
  '/:taskId/mention-candidates',
  requireAuth,
  ...taskCommentController.mentionCandidates,
);
tasksRouter.post('/:taskId/comments', requireAuth, ...taskCommentController.create);
tasksRouter.patch('/:taskId/comments/:commentId', requireAuth, ...taskCommentController.update);
tasksRouter.delete('/:taskId/comments/:commentId', requireAuth, ...taskCommentController.remove);
tasksRouter.post(
  '/:taskId/comments/:commentId/reactions',
  requireAuth,
  ...taskCommentController.addReaction,
);
tasksRouter.delete(
  '/:taskId/comments/:commentId/reactions/:emoji',
  requireAuth,
  ...taskCommentController.removeReaction,
);

// Feature 21: task attachments (local-first, S3-compatible later)
tasksRouter.get('/:taskId/attachments', requireAuth, ...taskAttachmentController.list);
tasksRouter.post(
  '/:taskId/attachments/init-upload',
  uploadSigningRateLimiter,
  requireAuth,
  ...taskAttachmentController.initUpload,
);
tasksRouter.put(
  '/:taskId/attachments/:attachmentId/upload-content',
  requireAuth,
  ...taskAttachmentController.uploadContent,
);
tasksRouter.post(
  '/:taskId/attachments/:attachmentId/confirm',
  requireAuth,
  ...taskAttachmentController.confirm,
);
tasksRouter.get(
  '/:taskId/attachments/:attachmentId/download',
  requireAuth,
  ...taskAttachmentController.download,
);
tasksRouter.get('/:taskId/attachments/:attachmentId/content', ...taskAttachmentController.content);
tasksRouter.delete(
  '/:taskId/attachments/:attachmentId',
  requireAuth,
  ...taskAttachmentController.remove,
);

tasksRouter.post('/', requireAuth, ...taskController.create);
tasksRouter.patch('/:taskId', requireAuth, ...taskController.update);
tasksRouter.post('/:taskId/move', requireAuth, ...taskController.move);
tasksRouter.post('/:taskId/archive', requireAuth, ...taskController.archive);
tasksRouter.post('/:taskId/restore', requireAuth, ...taskController.restore);
