import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { taskDependencyController } from '../controllers/task-dependency.controller.js';

export const taskDependenciesRouter = Router({ mergeParams: true });

taskDependenciesRouter.get('/', requireAuth, ...taskDependencyController.list);
taskDependenciesRouter.post('/', requireAuth, ...taskDependencyController.create);
taskDependenciesRouter.delete('/:dependencyId', requireAuth, ...taskDependencyController.remove);
