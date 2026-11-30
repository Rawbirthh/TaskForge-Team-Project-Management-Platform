import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { projectLabelController } from '../controllers/project-label.controller.js';

export const projectLabelsRouter = Router({ mergeParams: true });

projectLabelsRouter.get('/', requireAuth, ...projectLabelController.list);
projectLabelsRouter.post('/', requireAuth, ...projectLabelController.create);
projectLabelsRouter.patch('/:labelId', requireAuth, ...projectLabelController.update);
projectLabelsRouter.delete('/:labelId', requireAuth, ...projectLabelController.remove);
