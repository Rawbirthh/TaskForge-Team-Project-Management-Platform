import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { workspaceIdParamSchema } from '../schemas/workspace.schemas.js';
import {
  projectSearchQuerySchema,
  taskSearchQuerySchema,
  workspaceSearchQuerySchema,
} from '../schemas/search.schemas.js';
import { searchProjects, searchTasks, searchWorkspace } from '../services/search.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const searchController = {
  workspace: [
    validate({ params: workspaceIdParamSchema, query: workspaceSearchQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const query = getValidated<ReturnType<typeof workspaceSearchQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await searchWorkspace(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  projects: [
    validate({ params: workspaceIdParamSchema, query: projectSearchQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const query = getValidated<ReturnType<typeof projectSearchQuerySchema.parse>>(req, 'query');
        const result = await searchProjects(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  tasks: [
    validate({ params: workspaceIdParamSchema, query: taskSearchQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const query = getValidated<ReturnType<typeof taskSearchQuerySchema.parse>>(req, 'query');
        const result = await searchTasks(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
