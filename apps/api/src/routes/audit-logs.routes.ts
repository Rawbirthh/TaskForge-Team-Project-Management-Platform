import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { auditLogController } from '../controllers/audit-log.controller.js';

export const auditLogsRouter = Router({ mergeParams: true });

auditLogsRouter.get('/', requireAuth, ...auditLogController.list);
