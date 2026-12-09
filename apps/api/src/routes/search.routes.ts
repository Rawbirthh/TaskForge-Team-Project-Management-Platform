import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { searchController } from '../controllers/search.controller.js';

export const searchRouter = Router({ mergeParams: true });

searchRouter.get('/', requireAuth, ...searchController.workspace);
searchRouter.get('/projects', requireAuth, ...searchController.projects);
searchRouter.get('/tasks', requireAuth, ...searchController.tasks);
