import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { myWorkController } from '../controllers/my-work.controller.js';

export const myWorkRouter = Router({ mergeParams: true });

myWorkRouter.get('/tasks', requireAuth, ...myWorkController.listTasks);
