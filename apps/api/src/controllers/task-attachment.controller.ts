import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { taskParamSchema } from '../schemas/task.schemas.js';
import {
  initAttachmentUploadSchema,
  taskAttachmentListQuerySchema,
  taskAttachmentParamSchema,
  attachmentTokenQuerySchema,
} from '../schemas/task-attachment.schemas.js';
import type { InitAttachmentUploadInput } from '../schemas/task-attachment.schemas.js';
import {
  confirmTaskAttachment,
  deleteTaskAttachment,
  getTaskAttachmentContent,
  getTaskAttachmentDownload,
  initTaskAttachmentUpload,
  listTaskAttachments,
  uploadTaskAttachmentContent,
} from '../services/task-attachment.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth.userId;
}

export const taskAttachmentController = {
  list: [
    validate({ params: taskParamSchema, query: taskAttachmentListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const p = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const q = getValidated<{ page: number; limit: number }>(req, 'query');
        const result = await listTaskAttachments(p.workspaceId, p.projectId, p.taskId, userId, q);
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  ],

  initUpload: [
    validate({ params: taskParamSchema, body: initAttachmentUploadSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const p = getValidated<{ workspaceId: string; projectId: string; taskId: string }>(
          req,
          'params',
        );
        const body = getValidated<InitAttachmentUploadInput>(req, 'body');
        const result = await initTaskAttachmentUpload(
          p.workspaceId,
          p.projectId,
          p.taskId,
          userId,
          body,
        );
        res.status(201).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  ],

  uploadContent: [
    validate({ params: taskAttachmentParamSchema, query: attachmentTokenQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const p = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          attachmentId: string;
        }>(req, 'params');
        const q = getValidated<{ token: string }>(req, 'query');
        await uploadTaskAttachmentContent(
          p.workspaceId,
          p.projectId,
          p.taskId,
          p.attachmentId,
          userId,
          q.token,
          req,
        );
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  ],

  confirm: [
    validate({ params: taskAttachmentParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const p = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          attachmentId: string;
        }>(req, 'params');
        const result = await confirmTaskAttachment(
          p.workspaceId,
          p.projectId,
          p.taskId,
          p.attachmentId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  ],

  download: [
    validate({ params: taskAttachmentParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const p = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          attachmentId: string;
        }>(req, 'params');
        const result = await getTaskAttachmentDownload(
          p.workspaceId,
          p.projectId,
          p.taskId,
          p.attachmentId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  ],

  content: [
    validate({ params: taskAttachmentParamSchema, query: attachmentTokenQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const p = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          attachmentId: string;
        }>(req, 'params');
        const q = getValidated<{ token: string }>(req, 'query');
        const result = await getTaskAttachmentContent(
          p.workspaceId,
          p.projectId,
          p.taskId,
          p.attachmentId,
          q.token,
        );
        res.setHeader('Content-Type', result.contentType);
        res.setHeader('Content-Length', String(result.sizeBytes));
        res.setHeader('Content-Disposition', 'attachment; filename="' + result.fileName + '"');
        result.stream.pipe(res);
      } catch (err) {
        next(err);
      }
    },
  ],

  remove: [
    validate({ params: taskAttachmentParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const p = getValidated<{
          workspaceId: string;
          projectId: string;
          taskId: string;
          attachmentId: string;
        }>(req, 'params');
        const result = await deleteTaskAttachment(
          p.workspaceId,
          p.projectId,
          p.taskId,
          p.attachmentId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  ],
};
