import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { milestoneController } from '../controllers/milestone.controller.js';

export const milestonesRouter = Router({ mergeParams: true });

milestonesRouter.get('/', requireAuth, ...milestoneController.list);
milestonesRouter.post('/', requireAuth, ...milestoneController.create);
milestonesRouter.patch('/:milestoneId', requireAuth, ...milestoneController.update);
milestonesRouter.post('/:milestoneId/complete', requireAuth, ...milestoneController.complete);
milestonesRouter.post('/:milestoneId/archive', requireAuth, ...milestoneController.archive);
milestonesRouter.post('/:milestoneId/reopen', requireAuth, ...milestoneController.reopen);
