import type { NextFunction, Request, Response } from 'express';
import {
  createWorkflowStatus,
  deleteWorkflowStatus,
  listWorkflowStatuses,
  reorderWorkflowStatuses,
  updateWorkflowStatus,
} from '../services/workflow-status.service.js';
import { validate, getValidated } from '../middleware/validate.js';
import { projectIdParamSchema } from '../schemas/project.schemas.js';
import {
  createWorkflowStatusSchema,
  deleteWorkflowStatusSchema,
  reorderWorkflowStatusesSchema,
  updateWorkflowStatusSchema,
  workflowStatusListQuerySchema,
  workflowStatusParamSchema,
} from '../schemas/workflow-status.schemas.js';
import { AppError } from '../errors/app-error.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const workflowStatusController = {
  list: [
    validate({ params: projectIdParamSchema, query: workflowStatusListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const result = await listWorkflowStatuses(params.workspaceId, params.projectId, userId);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  create: [
    validate({ params: projectIdParamSchema, body: createWorkflowStatusSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createWorkflowStatusSchema.parse>>(req, 'body');
        const result = await createWorkflowStatus(
          params.workspaceId,
          params.projectId,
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
    validate({ params: workflowStatusParamSchema, body: updateWorkflowStatusSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; statusId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof updateWorkflowStatusSchema.parse>>(req, 'body');
        const result = await updateWorkflowStatus(
          params.workspaceId,
          params.projectId,
          params.statusId,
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
    validate({ params: projectIdParamSchema, body: reorderWorkflowStatusesSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof reorderWorkflowStatusesSchema.parse>>(
          req,
          'body',
        );
        const result = await reorderWorkflowStatuses(
          params.workspaceId,
          params.projectId,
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
    validate({ params: workflowStatusParamSchema, body: deleteWorkflowStatusSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string; statusId: string }>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof deleteWorkflowStatusSchema.parse>>(req, 'body');
        await deleteWorkflowStatus(
          params.workspaceId,
          params.projectId,
          params.statusId,
          userId,
          body,
        );
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  ],
};
