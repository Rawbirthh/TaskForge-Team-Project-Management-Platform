import { Router } from 'express';
import { workflowStatusController } from '../controllers/workflow-status.controller.js';
import { requireAuth } from '../middleware/auth.js';

export const workflowStatusesRouter = Router({ mergeParams: true });

workflowStatusesRouter.get('/', requireAuth, ...workflowStatusController.list);
workflowStatusesRouter.post('/', requireAuth, ...workflowStatusController.create);
workflowStatusesRouter.post('/reorder', requireAuth, ...workflowStatusController.reorder);
workflowStatusesRouter.patch('/:statusId', requireAuth, ...workflowStatusController.update);
workflowStatusesRouter.delete('/:statusId', requireAuth, ...workflowStatusController.remove);
