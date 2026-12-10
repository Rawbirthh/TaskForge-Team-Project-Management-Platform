import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  createTaskChecklistItemSchema,
  reorderTaskChecklistItemsSchema,
  taskChecklistItemParamSchema,
  taskChecklistParamSchema,
  updateTaskChecklistItemSchema,
} from '../schemas/task-checklist.schemas.js';
import {
  createTaskChecklistItem,
  deleteTaskChecklistItem,
  listTaskChecklist,
  reorderTaskChecklistItems,
  updateTaskChecklistItem,
} from '../services/task-checklist.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const taskChecklistController = {
  list: [
    validate({ params: taskChecklistParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const result = await listTaskChecklist(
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

  create: [
    validate({ params: taskChecklistParamSchema, body: createTaskChecklistItemSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof createTaskChecklistItemSchema.parse>>(
          req,
          'body',
        );
        const result = await createTaskChecklistItem(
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

  update: [
    validate({ params: taskChecklistItemParamSchema, body: updateTaskChecklistItemSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          itemId: string;
        }>(req, 'params');
        const body = getValidated<ReturnType<typeof updateTaskChecklistItemSchema.parse>>(
          req,
          'body',
        );
        const result = await updateTaskChecklistItem(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.itemId,
          userId,
          body,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  reorder: [
    validate({ params: taskChecklistParamSchema, body: reorderTaskChecklistItemsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof reorderTaskChecklistItemsSchema.parse>>(
          req,
          'body',
        );
        const result = await reorderTaskChecklistItems(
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

  remove: [
    validate({ params: taskChecklistItemParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          itemId: string;
        }>(req, 'params');
        const result = await deleteTaskChecklistItem(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.itemId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
