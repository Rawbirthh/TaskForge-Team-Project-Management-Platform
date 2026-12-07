import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  projectActivityListQuerySchema,
  projectActivityParamSchema,
} from '../schemas/project-activity.schemas.js';
import type { ProjectActivityListQuery } from '../schemas/project-activity.schemas.js';
import { listProjectActivity } from '../services/task-activity.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const projectActivityController = {
  list: [
    validate({ params: projectActivityParamSchema, query: projectActivityListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const query = getValidated<ProjectActivityListQuery>(req, 'query');
        const result = await listProjectActivity(
          params.workspaceId,
          params.projectId,
          userId,
          query,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
