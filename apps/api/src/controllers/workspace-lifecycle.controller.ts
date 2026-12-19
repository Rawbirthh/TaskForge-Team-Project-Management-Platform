import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { getRequestId } from '../lib/request-id.js';
import { getValidated, validate } from '../middleware/validate.js';
import {
  workspaceDeletionActionSchema,
  workspaceExportDownloadQuerySchema,
  workspaceExportIdParamSchema,
  workspaceExportListQuerySchema,
  workspaceIdParamSchema,
  workspaceLifecycleActionSchema,
} from '../schemas/workspace-lifecycle.schemas.js';
import {
  archiveWorkspace,
  cancelWorkspaceDeletion,
  getWorkspaceLifecycle,
  requestWorkspaceDeletion,
  unarchiveWorkspace,
} from '../services/workspace-lifecycle.service.js';
import {
  createWorkspaceExportDownload,
  getWorkspaceExport,
  listWorkspaceExports,
  requestWorkspaceExport,
  resolveWorkspaceExportDownload,
} from '../services/workspace-export.service.js';

function requireAuthUser(req: Request) {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth;
}

export const workspaceLifecycleController = {
  getLifecycle: [
    validate({ params: workspaceIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const lifecycle = await getWorkspaceLifecycle({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
        });
        res.status(200).json({ data: { lifecycle } });
      } catch (e) {
        next(e);
      }
    },
  ],

  archive: [
    validate({ params: workspaceIdParamSchema, body: workspaceLifecycleActionSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const lifecycle = await archiveWorkspace({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
          requestId: getRequestId(req),
        });
        res.status(200).json({ data: { lifecycle } });
      } catch (e) {
        next(e);
      }
    },
  ],

  unarchive: [
    validate({ params: workspaceIdParamSchema, body: workspaceLifecycleActionSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const lifecycle = await unarchiveWorkspace({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
          requestId: getRequestId(req),
        });
        res.status(200).json({ data: { lifecycle } });
      } catch (e) {
        next(e);
      }
    },
  ],

  requestDeletion: [
    validate({ params: workspaceIdParamSchema, body: workspaceDeletionActionSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const body = getValidated<{
          currentPassword: string;
          workspaceSlug: string;
          confirm: true;
        }>(req, 'body');
        const lifecycle = await requestWorkspaceDeletion({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
          currentPassword: body.currentPassword,
          workspaceSlug: body.workspaceSlug,
          requestId: getRequestId(req),
        });
        res.status(200).json({ data: { lifecycle } });
      } catch (e) {
        next(e);
      }
    },
  ],

  cancelDeletion: [
    validate({ params: workspaceIdParamSchema, body: workspaceDeletionActionSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const body = getValidated<{
          currentPassword: string;
          workspaceSlug: string;
          confirm: true;
        }>(req, 'body');
        const lifecycle = await cancelWorkspaceDeletion({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
          currentPassword: body.currentPassword,
          workspaceSlug: body.workspaceSlug,
          requestId: getRequestId(req),
        });
        res.status(200).json({ data: { lifecycle } });
      } catch (e) {
        next(e);
      }
    },
  ],

  requestExport: [
    validate({ params: workspaceIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const exportRow = await requestWorkspaceExport({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
          requestId: getRequestId(req),
        });
        res.status(202).json({ data: { export: exportRow } });
      } catch (e) {
        next(e);
      }
    },
  ],

  listExports: [
    validate({ params: workspaceIdParamSchema, query: workspaceExportListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const query = getValidated<{ page: number; limit: number }>(req, 'query');
        const result = await listWorkspaceExports({
          workspaceId: params.workspaceId,
          actorUserId: auth.userId,
          page: query.page,
          limit: query.limit,
        });
        res.status(200).json({ data: result });
      } catch (e) {
        next(e);
      }
    },
  ],

  getExport: [
    validate({ params: workspaceExportIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string; exportId: string }>(req, 'params');
        const exportRow = await getWorkspaceExport({
          workspaceId: params.workspaceId,
          exportId: params.exportId,
          actorUserId: auth.userId,
        });
        res.status(200).json({ data: { export: exportRow } });
      } catch (e) {
        next(e);
      }
    },
  ],

  downloadExport: [
    validate({ params: workspaceExportIdParamSchema, query: workspaceExportDownloadQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = getValidated<{ workspaceId: string; exportId: string }>(req, 'params');
        const query = getValidated<{ token: string }>(req, 'query');
        const file = await resolveWorkspaceExportDownload({
          workspaceId: params.workspaceId,
          exportId: params.exportId,
          token: query.token,
        });
        res.setHeader('Content-Type', file.contentType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${file.fileName.replace(/"/g, '')}"`,
        );
        file.stream.pipe(res);
      } catch (e) {
        next(e);
      }
    },
  ],

  createExportDownload: [
    validate({ params: workspaceExportIdParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = requireAuthUser(req);
        const params = getValidated<{ workspaceId: string; exportId: string }>(req, 'params');
        const result = await createWorkspaceExportDownload({
          workspaceId: params.workspaceId,
          exportId: params.exportId,
          actorUserId: auth.userId,
          requestId: getRequestId(req),
        });
        res.status(200).json({ data: result });
      } catch (e) {
        next(e);
      }
    },
  ],
};
