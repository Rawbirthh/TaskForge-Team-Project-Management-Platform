import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { projectIdParamSchema } from '../schemas/project.schemas.js';
import {
  createMilestoneSchema,
  milestoneIdParamSchema,
  milestoneListQuerySchema,
  updateMilestoneSchema,
} from '../schemas/milestone.schemas.js';
import {
  archiveMilestone,
  completeMilestone,
  createMilestone,
  listMilestones,
  reopenMilestone,
  updateMilestone,
} from '../services/milestone.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const milestoneController = {
  list: [
    validate({ params: projectIdParamSchema, query: milestoneListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const query = getValidated<ReturnType<typeof milestoneListQuerySchema.parse>>(req, 'query');
        const result = await listMilestones(params.workspaceId, params.projectId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  create: [
    validate({ params: projectIdParamSchema, body: createMilestoneSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createMilestoneSchema.parse>>(req, 'body');
        const milestone = await createMilestone(params.workspaceId, params.projectId, userId, body);
        res.status(201).json({ data: { milestone } });
      } catch (error) {
        next(error);
      }
    },
  ],

  update: [
    validate({ params: milestoneIdParamSchema, body: updateMilestoneSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          milestoneId: string;
        }>(req, 'params');
        const body = getValidated<ReturnType<typeof updateMilestoneSchema.parse>>(req, 'body');
        const milestone = await updateMilestone(
          params.workspaceId,
          params.projectId,
          params.milestoneId,
          userId,
          body,
        );
        res.status(200).json({ data: { milestone } });
      } catch (error) {
        next(error);
      }
    },
  ],

  complete: [
    validate({ params: milestoneIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          milestoneId: string;
        }>(req, 'params');
        const milestone = await completeMilestone(
          params.workspaceId,
          params.projectId,
          params.milestoneId,
          userId,
        );
        res.status(200).json({ data: { milestone } });
      } catch (error) {
        next(error);
      }
    },
  ],

  archive: [
    validate({ params: milestoneIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          milestoneId: string;
        }>(req, 'params');
        const milestone = await archiveMilestone(
          params.workspaceId,
          params.projectId,
          params.milestoneId,
          userId,
        );
        res.status(200).json({ data: { milestone } });
      } catch (error) {
        next(error);
      }
    },
  ],

  reopen: [
    validate({ params: milestoneIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          milestoneId: string;
        }>(req, 'params');
        const milestone = await reopenMilestone(
          params.workspaceId,
          params.projectId,
          params.milestoneId,
          userId,
        );
        res.status(200).json({ data: { milestone } });
      } catch (error) {
        next(error);
      }
    },
  ],
};
