import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  projectCalendarParamSchema,
  projectCalendarQuerySchema,
  workspaceCalendarParamSchema,
  workspaceCalendarQuerySchema,
  type ProjectCalendarParamInput,
  type ProjectCalendarQueryInput,
  type WorkspaceCalendarParamInput,
  type WorkspaceCalendarQueryInput,
} from '../schemas/calendar.schemas.js';
import { getProjectCalendar, getWorkspaceCalendar } from '../services/calendar.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const calendarController = {
  project: [
    validate({ params: projectCalendarParamSchema, query: projectCalendarQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ProjectCalendarParamInput>(req, 'params');
        const query = getValidated<ProjectCalendarQueryInput>(req, 'query');
        const calendar = await getProjectCalendar(
          params.workspaceId,
          params.projectId,
          userId,
          query,
        );
        res.status(200).json({ data: { calendar } });
      } catch (error) {
        next(error);
      }
    },
  ],

  workspace: [
    validate({ params: workspaceCalendarParamSchema, query: workspaceCalendarQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceCalendarParamInput>(req, 'params');
        const query = getValidated<WorkspaceCalendarQueryInput>(req, 'query');
        const calendar = await getWorkspaceCalendar(params.workspaceId, userId, query);
        res.status(200).json({ data: { calendar } });
      } catch (error) {
        next(error);
      }
    },
  ],
};
