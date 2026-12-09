import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { workspaceIdParamSchema } from '../schemas/workspace.schemas.js';
import {
  createSavedViewSchema,
  reorderSavedViewsSchema,
  savedViewIdParamSchema,
  savedViewListQuerySchema,
  updateSavedViewSchema,
} from '../schemas/saved-view.schemas.js';
import {
  createSavedView,
  deleteSavedView,
  duplicateSavedView,
  getSavedView,
  listSavedViews,
  reorderSavedViews,
  updateSavedView,
} from '../services/saved-view.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth.userId;
}

export const savedViewController = {
  list: [
    validate({ params: workspaceIdParamSchema, query: savedViewListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const query = getValidated<ReturnType<typeof savedViewListQuerySchema.parse>>(req, 'query');
        const result = await listSavedViews(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  create: [
    validate({ params: workspaceIdParamSchema, body: createSavedViewSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const body = getValidated<ReturnType<typeof createSavedViewSchema.parse>>(req, 'body');
        const savedView = await createSavedView(params.workspaceId, userId, body);
        res.status(201).json({ data: { savedView } });
      } catch (error) {
        next(error);
      }
    },
  ],
  get: [
    validate({ params: savedViewIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof savedViewIdParamSchema.parse>>(req, 'params');
        const savedView = await getSavedView(params.workspaceId, userId, params.viewId);
        res.status(200).json({ data: { savedView } });
      } catch (error) {
        next(error);
      }
    },
  ],
  update: [
    validate({ params: savedViewIdParamSchema, body: updateSavedViewSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof savedViewIdParamSchema.parse>>(req, 'params');
        const body = getValidated<ReturnType<typeof updateSavedViewSchema.parse>>(req, 'body');
        const savedView = await updateSavedView(params.workspaceId, userId, params.viewId, body);
        res.status(200).json({ data: { savedView } });
      } catch (error) {
        next(error);
      }
    },
  ],
  duplicate: [
    validate({ params: savedViewIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof savedViewIdParamSchema.parse>>(req, 'params');
        const savedView = await duplicateSavedView(params.workspaceId, userId, params.viewId);
        res.status(201).json({ data: { savedView } });
      } catch (error) {
        next(error);
      }
    },
  ],
  reorder: [
    validate({ params: workspaceIdParamSchema, body: reorderSavedViewsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof workspaceIdParamSchema.parse>>(req, 'params');
        const body = getValidated<ReturnType<typeof reorderSavedViewsSchema.parse>>(req, 'body');
        const result = await reorderSavedViews(params.workspaceId, userId, body);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  delete: [
    validate({ params: savedViewIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof savedViewIdParamSchema.parse>>(req, 'params');
        const result = await deleteSavedView(params.workspaceId, userId, params.viewId);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
