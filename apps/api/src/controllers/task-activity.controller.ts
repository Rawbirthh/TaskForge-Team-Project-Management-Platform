import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { taskParamSchema } from '../schemas/task.schemas.js';
import { taskActivityListQuerySchema } from '../schemas/task-activity.schemas.js';
import { listTaskActivity } from '../services/task-activity.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const taskActivityController = {
  list: [
    validate({ params: taskParamSchema, query: taskActivityListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const query = getValidated<{ page: number; limit: number }>(req, 'query');
        const result = await listTaskActivity(
          params.workspaceId,
          params.projectId,
          params.taskId,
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
