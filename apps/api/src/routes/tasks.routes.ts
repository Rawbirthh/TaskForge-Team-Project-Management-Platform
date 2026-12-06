import { Router } from 'express';
import { taskController } from '../controllers/task.controller.js';
import { requireAuth } from '../middleware/auth.js';

export const tasksRouter = Router({ mergeParams: true });

tasksRouter.get('/', requireAuth, ...taskController.list);
tasksRouter.get('/:taskId', requireAuth, ...taskController.get);
tasksRouter.get('/:taskId/subtasks', requireAuth, ...taskController.listSubtasks);
tasksRouter.post('/', requireAuth, ...taskController.create);
tasksRouter.patch('/:taskId', requireAuth, ...taskController.update);
tasksRouter.post('/:taskId/move', requireAuth, ...taskController.move);
tasksRouter.post('/:taskId/archive', requireAuth, ...taskController.archive);
tasksRouter.post('/:taskId/restore', requireAuth, ...taskController.restore);
