import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { workspaceIdParamSchema } from '../schemas/workspace.schemas.js';
import { myWorkTasksQuerySchema } from '../schemas/my-work.schemas.js';
import { listMyWorkTasks } from '../services/my-work.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const myWorkController = {
  listTasks: [
    validate({ params: workspaceIdParamSchema, query: myWorkTasksQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const query = getValidated<ReturnType<typeof myWorkTasksQuerySchema.parse>>(req, 'query');
        const result = await listMyWorkTasks(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
