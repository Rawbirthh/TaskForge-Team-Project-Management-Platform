import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { workspaceIdParamSchema } from '../schemas/workspace.schemas.js';
import {
  createProjectFromTemplateSchema,
  createProjectTemplateSchema,
  createTemplateFromProjectSchema,
  updateProjectTemplateSchema,
  workspaceTemplateListQuerySchema,
  workspaceTemplateParamSchema,
} from '../schemas/project-template.schemas.js';
import {
  archiveProjectTemplate,
  createProjectFromTemplate,
  createProjectTemplate,
  createTemplateFromProject,
  getProjectTemplate,
  listProjectTemplates,
  restoreProjectTemplate,
  updateProjectTemplate,
} from '../services/project-template.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth.userId;
}

export const projectTemplateController = {
  list: [
    validate({ params: workspaceIdParamSchema, query: workspaceTemplateListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const query = getValidated<ReturnType<typeof workspaceTemplateListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listProjectTemplates(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  get: [
    validate({ params: workspaceTemplateParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; templateId: string }>(req, 'params');
        const template = await getProjectTemplate(params.workspaceId, params.templateId, userId);
        res.status(200).json({ data: { template } });
      } catch (error) {
        next(error);
      }
    },
  ],
  create: [
    validate({ params: workspaceIdParamSchema, body: createProjectTemplateSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createProjectTemplateSchema.parse>>(
          req,
          'body',
        );
        const template = await createProjectTemplate(params.workspaceId, userId, body);
        res.status(201).json({ data: { template } });
      } catch (error) {
        next(error);
      }
    },
  ],
  createFromProject: [
    validate({ params: workspaceIdParamSchema, body: createTemplateFromProjectSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createTemplateFromProjectSchema.parse>>(
          req,
          'body',
        );
        const template = await createTemplateFromProject(params.workspaceId, userId, body);
        res.status(201).json({ data: { template } });
      } catch (error) {
        next(error);
      }
    },
  ],
  update: [
    validate({ params: workspaceTemplateParamSchema, body: updateProjectTemplateSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; templateId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof updateProjectTemplateSchema.parse>>(
          req,
          'body',
        );
        const template = await updateProjectTemplate(
          params.workspaceId,
          params.templateId,
          userId,
          body,
        );
        res.status(200).json({ data: { template } });
      } catch (error) {
        next(error);
      }
    },
  ],
  archive: [
    validate({ params: workspaceTemplateParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; templateId: string }>(req, 'params');
        const template = await archiveProjectTemplate(
          params.workspaceId,
          params.templateId,
          userId,
        );
        res.status(200).json({ data: { template } });
      } catch (error) {
        next(error);
      }
    },
  ],
  restore: [
    validate({ params: workspaceTemplateParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; templateId: string }>(req, 'params');
        const template = await restoreProjectTemplate(
          params.workspaceId,
          params.templateId,
          userId,
        );
        res.status(200).json({ data: { template } });
      } catch (error) {
        next(error);
      }
    },
  ],
  createProject: [
    validate({ params: workspaceIdParamSchema, body: createProjectFromTemplateSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const body = getValidated<ReturnType<typeof createProjectFromTemplateSchema.parse>>(
          req,
          'body',
        );
        const result = await createProjectFromTemplate(params.workspaceId, userId, body);
        res.status(201).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
