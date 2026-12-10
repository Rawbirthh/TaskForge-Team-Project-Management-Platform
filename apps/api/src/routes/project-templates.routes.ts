import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { projectTemplateController } from '../controllers/project-template.controller.js';

export const projectTemplatesRouter = Router({ mergeParams: true });

projectTemplatesRouter.get('/', requireAuth, ...projectTemplateController.list);
projectTemplatesRouter.post('/', requireAuth, ...projectTemplateController.create);
projectTemplatesRouter.post(
  '/from-project',
  requireAuth,
  ...projectTemplateController.createFromProject,
);
projectTemplatesRouter.get('/:templateId', requireAuth, ...projectTemplateController.get);
projectTemplatesRouter.patch('/:templateId', requireAuth, ...projectTemplateController.update);
projectTemplatesRouter.post(
  '/:templateId/archive',
  requireAuth,
  ...projectTemplateController.archive,
);
projectTemplatesRouter.post(
  '/:templateId/restore',
  requireAuth,
  ...projectTemplateController.restore,
);
