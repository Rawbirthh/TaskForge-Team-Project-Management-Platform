import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { analyticsController } from '../controllers/analytics.controller.js';

export const analyticsRouter = Router({ mergeParams: true });

analyticsRouter.get('/summary', requireAuth, ...analyticsController.workspaceSummary);
