import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  createTaskDependencySchema,
  taskDependencyDeleteParamSchema,
  taskDependencyListQuerySchema,
  taskDependencyParamSchema,
} from '../schemas/task-dependency.schemas.js';
import {
  createTaskDependency,
  deleteTaskDependency,
  listTaskDependencies,
} from '../services/task-dependency.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const taskDependencyController = {
  list: [
    validate({ params: taskDependencyParamSchema, query: taskDependencyListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const query = getValidated<ReturnType<typeof taskDependencyListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listTaskDependencies(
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

  create: [
    validate({ params: taskDependencyParamSchema, body: createTaskDependencySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof createTaskDependencySchema.parse>>(req, 'body');
        const result = await createTaskDependency(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
          body,
        );
        res.status(201).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  remove: [
    validate({ params: taskDependencyDeleteParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          dependencyId: string;
        }>(req, 'params');
        const result = await deleteTaskDependency(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.dependencyId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
