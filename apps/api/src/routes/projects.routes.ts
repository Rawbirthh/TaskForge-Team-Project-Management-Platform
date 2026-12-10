import { Router } from 'express';
import { projectController } from '../controllers/project.controller.js';
import { projectActivityController } from '../controllers/project-activity.controller.js';
import { analyticsController } from '../controllers/analytics.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { taskRecurrencesRouter } from './task-recurrences.routes.js';
import { projectTemplateController } from '../controllers/project-template.controller.js';

export const projectsRouter = Router({ mergeParams: true });

projectsRouter.post('/', requireAuth, ...projectController.create);
projectsRouter.post('/from-template', requireAuth, ...projectTemplateController.createProject);
projectsRouter.get('/', requireAuth, ...projectController.list);
projectsRouter.get('/:projectId', requireAuth, ...projectController.get);
projectsRouter.get('/:projectId/overview', requireAuth, ...projectController.overview);
projectsRouter.get('/:projectId/analytics', requireAuth, ...analyticsController.project);
projectsRouter.get('/:projectId/activity', requireAuth, ...projectActivityController.list);
projectsRouter.use('/:projectId/task-recurrences', taskRecurrencesRouter);
projectsRouter.patch('/:projectId', requireAuth, ...projectController.update);
projectsRouter.post('/:projectId/archive', requireAuth, ...projectController.archive);
projectsRouter.post('/:projectId/restore', requireAuth, ...projectController.restore);
