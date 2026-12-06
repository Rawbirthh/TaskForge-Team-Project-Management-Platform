import type { NextFunction, Request, Response } from 'express';
import {
  archiveTask,
  createTask,
  getTask,
  listSubtasks,
  listTasks,
  moveTask,
  restoreTask,
  updateTask,
} from '../services/task.service.js';
import { validate, getValidated } from '../middleware/validate.js';
import { projectIdParamSchema } from '../schemas/project.schemas.js';
import {
  createTaskSchema,
  moveTaskSchema,
  subtaskListQuerySchema,
  taskListQuerySchema,
  taskParamSchema,
  updateTaskSchema,
} from '../schemas/task.schemas.js';
import { AppError } from '../errors/app-error.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const taskController = {
  list: [
    validate({ params: projectIdParamSchema, query: taskListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const query = getValidated<ReturnType<typeof taskListQuerySchema.parse>>(req, 'query');
        const result = await listTasks(params.workspaceId, params.projectId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  get: [
    validate({ params: taskParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const result = await getTask(params.workspaceId, params.projectId, params.taskId, userId);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  listSubtasks: [
    validate({ params: taskParamSchema, query: subtaskListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const query = getValidated<ReturnType<typeof subtaskListQuerySchema.parse>>(req, 'query');
        const result = await listSubtasks(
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
    validate({ params: projectIdParamSchema, body: createTaskSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createTaskSchema.parse>>(req, 'body');
        const result = await createTask(params.workspaceId, params.projectId, userId, body);
        res.status(201).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  update: [
    validate({ params: taskParamSchema, body: updateTaskSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof updateTaskSchema.parse>>(req, 'body');
        const result = await updateTask(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
          body,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  move: [
    validate({ params: taskParamSchema, body: moveTaskSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof moveTaskSchema.parse>>(req, 'body');
        const result = await moveTask(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
          body,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  archive: [
    validate({ params: taskParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const result = await archiveTask(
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

  restore: [
    validate({ params: taskParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const result = await restoreTask(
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
