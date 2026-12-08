import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { taskParamSchema } from '../schemas/task.schemas.js';
import { emptyBodySchema, taskWatcherListQuerySchema } from '../schemas/task-watcher.schemas.js';
import { listTaskWatchers, unwatchTask, watchTask } from '../services/task-watcher.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

type TaskParams = { workspaceId: string; projectId: string; taskId: string };

export const taskWatcherController = {
  list: [
    validate({ params: taskParamSchema, query: taskWatcherListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<TaskParams>(req, 'params');
        const query = getValidated<ReturnType<typeof taskWatcherListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listTaskWatchers(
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

  watch: [
    validate({ params: taskParamSchema, body: emptyBodySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<TaskParams>(req, 'params');
        const result = await watchTask(params.workspaceId, params.projectId, params.taskId, userId);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  unwatch: [
    validate({ params: taskParamSchema, body: emptyBodySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<TaskParams>(req, 'params');
        const result = await unwatchTask(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
