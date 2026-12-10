import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { taskRecurrenceController } from '../controllers/task-recurrence.controller.js';

export const taskRecurrencesRouter = Router({ mergeParams: true });

taskRecurrencesRouter.post('/', requireAuth, ...taskRecurrenceController.create);
taskRecurrencesRouter.get('/', requireAuth, ...taskRecurrenceController.list);
taskRecurrencesRouter.get('/:recurrenceId', requireAuth, ...taskRecurrenceController.get);
taskRecurrencesRouter.patch('/:recurrenceId', requireAuth, ...taskRecurrenceController.update);
taskRecurrencesRouter.post('/:recurrenceId/pause', requireAuth, ...taskRecurrenceController.pause);
taskRecurrencesRouter.post(
  '/:recurrenceId/resume',
  requireAuth,
  ...taskRecurrenceController.resume,
);
taskRecurrencesRouter.post('/:recurrenceId/end', requireAuth, ...taskRecurrenceController.end);
