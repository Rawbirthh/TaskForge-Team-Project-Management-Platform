import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  analyticsRangeQuerySchema,
  projectAnalyticsParamSchema,
  workspaceAnalyticsParamSchema,
  workspaceAnalyticsSummaryQuerySchema,
} from '../schemas/analytics.schemas.js';
import {
  getProjectAnalytics,
  getWorkspaceAnalyticsSummary,
} from '../services/analytics.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const analyticsController = {
  project: [
    validate({ params: projectAnalyticsParamSchema, query: analyticsRangeQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string; projectId: string }>(req, 'params');
        const query = getValidated<{ from?: string; to?: string }>(req, 'query');
        const result = await getProjectAnalytics(
          params.workspaceId,
          params.projectId,
          userId,
          query,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  workspaceSummary: [
    validate({
      params: workspaceAnalyticsParamSchema,
      query: workspaceAnalyticsSummaryQuerySchema,
    }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<{ workspaceId: string }>(req, 'params');
        const query = getValidated<{
          from?: string;
          to?: string;
          page: number;
          limit: number;
          sort: 'name' | 'overdue' | 'activeTasks' | 'completedInRange';
          direction?: 'asc' | 'desc';
        }>(req, 'query');
        const result = await getWorkspaceAnalyticsSummary(params.workspaceId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
