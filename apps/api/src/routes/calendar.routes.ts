import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { calendarController } from '../controllers/calendar.controller.js';

export const projectCalendarRouter = Router({ mergeParams: true });
projectCalendarRouter.get('/', requireAuth, ...calendarController.project);

export const workspaceCalendarRouter = Router({ mergeParams: true });
workspaceCalendarRouter.get('/', requireAuth, ...calendarController.workspace);
