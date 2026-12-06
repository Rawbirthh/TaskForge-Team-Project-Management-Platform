import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { projectIdParamSchema } from '../schemas/project.schemas.js';
import { boardQuerySchema } from '../schemas/board.schemas.js';
import { getProjectBoard } from '../services/task.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const boardController = {
  get: [
    validate({ params: projectIdParamSchema, query: boardQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const query = getValidated<{
          limit: number;
          assigneeId?: string;
          priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
          labelId?: string;
          due?: 'OVERDUE' | 'UPCOMING' | 'NONE';
        }>(req, 'query');
        const result = await getProjectBoard(params.workspaceId, params.projectId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
