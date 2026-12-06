import { Router } from 'express';
import { taskController } from '../controllers/task.controller.js';
import { taskCommentController } from '../controllers/task-comment.controller.js';
import { requireAuth } from '../middleware/auth.js';

export const tasksRouter = Router({ mergeParams: true });

tasksRouter.get('/', requireAuth, ...taskController.list);
tasksRouter.get('/:taskId', requireAuth, ...taskController.get);
tasksRouter.get('/:taskId/subtasks', requireAuth, ...taskController.listSubtasks);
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
tasksRouter.post('/', requireAuth, ...taskController.create);
tasksRouter.patch('/:taskId', requireAuth, ...taskController.update);
tasksRouter.post('/:taskId/move', requireAuth, ...taskController.move);
tasksRouter.post('/:taskId/archive', requireAuth, ...taskController.archive);
tasksRouter.post('/:taskId/restore', requireAuth, ...taskController.restore);
