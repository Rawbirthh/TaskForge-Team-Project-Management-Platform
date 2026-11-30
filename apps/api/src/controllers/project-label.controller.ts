import type { NextFunction, Request, Response } from 'express';
import { validate, getValidated } from '../middleware/validate.js';
import { projectIdParamSchema } from '../schemas/project.schemas.js';
import {
  createProjectLabelSchema,
  projectLabelListQuerySchema,
  projectLabelParamSchema,
  updateProjectLabelSchema,
} from '../schemas/project-label.schemas.js';
import { AppError } from '../errors/app-error.js';
import {
  createProjectLabel,
  deleteProjectLabel,
  listProjectLabels,
  updateProjectLabel,
} from '../services/project-label.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const projectLabelController = {
  list: [
    validate({ params: projectIdParamSchema, query: projectLabelListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const query = getValidated<ReturnType<typeof projectLabelListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listProjectLabels(params.workspaceId, params.projectId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  create: [
    validate({ params: projectIdParamSchema, body: createProjectLabelSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createProjectLabelSchema.parse>>(req, 'body');
        const label = await createProjectLabel(params.workspaceId, params.projectId, userId, body);
        res.status(201).json({ data: { label } });
      } catch (error) {
        next(error);
      }
    },
  ],

  update: [
    validate({ params: projectLabelParamSchema, body: updateProjectLabelSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          labelId: string;
        }>(req, 'params');
        const body = getValidated<ReturnType<typeof updateProjectLabelSchema.parse>>(req, 'body');
        const label = await updateProjectLabel(
          params.workspaceId,
          params.projectId,
          params.labelId,
          userId,
          body,
        );
        res.status(200).json({ data: { label } });
      } catch (error) {
        next(error);
      }
    },
  ],

  remove: [
    validate({ params: projectLabelParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{
          workspaceId: string;
          projectId: string;
          labelId: string;
        }>(req, 'params');
        await deleteProjectLabel(params.workspaceId, params.projectId, params.labelId, userId);
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  ],
};
