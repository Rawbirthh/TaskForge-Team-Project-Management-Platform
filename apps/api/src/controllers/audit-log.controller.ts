import type { NextFunction, Request, Response } from 'express';
import { listWorkspaceAuditLogs } from '../services/audit-log.service.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  auditLogListQuerySchema,
  workspaceAuditLogParamsSchema,
} from '../schemas/audit-log.schemas.js';
import { AppError } from '../errors/app-error.js';
import { getRequestId } from '../lib/request-id.js';

export const auditLogController = {
  list: [
    validate({ params: workspaceAuditLogParamsSchema, query: auditLogListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const query = getValidated<ReturnType<typeof auditLogListQuerySchema.parse>>(req, 'query');
        const result = await listWorkspaceAuditLogs({
          workspaceId: params.workspaceId,
          actorUserId: req.auth.userId,
          requestId: getRequestId(req),
          query,
        });
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
