import { Router } from 'express';
import { env } from '../config/env.js';
import { healthRouter } from './health.routes.js';
import { authRouter } from './auth.routes.js';
import { usersRouter } from './users.routes.js';
import { workspacesRouter } from './workspaces.routes.js';
import { projectsRouter } from './projects.routes.js';
import { projectMembersRouter } from './project-members.routes.js';
import { workflowStatusesRouter } from './workflow-statuses.routes.js';
import { tasksRouter } from './tasks.routes.js';
import { projectLabelsRouter } from './project-labels.routes.js';
import { milestonesRouter } from './milestones.routes.js';
import { boardRouter } from './board.routes.js';
import { invitationsRouter } from './invitations.routes.js';
import { notificationsRouter } from './notifications.routes.js';
import { searchRouter } from './search.routes.js';
import { myWorkRouter } from './my-work.routes.js';
import { savedViewsRouter } from './saved-views.routes.js';
import { analyticsRouter } from './analytics.routes.js';
import { projectTemplatesRouter } from './project-templates.routes.js';
import { auditLogsRouter } from './audit-logs.routes.js';
import { chatRouter } from './chat.routes.js';
import { projectCalendarRouter, workspaceCalendarRouter } from './calendar.routes.js';
import { requireAuth } from '../middleware/auth.js';
import { authController } from '../controllers/auth.controller.js';

export const apiRouter = Router();

apiRouter.get('/', (_req, res) => {
  res.json({
    data: {
      name: 'TaskForge API',
      version: env.APP_VERSION,
      health: '/api/v1/health',
      readiness: '/api/v1/health/ready',
    },
  });
});

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/workspaces/:workspaceId/projects/:projectId/members', projectMembersRouter);
apiRouter.use(
  '/workspaces/:workspaceId/projects/:projectId/workflow-statuses',
  workflowStatusesRouter,
);
apiRouter.use('/workspaces/:workspaceId/projects/:projectId/board', boardRouter);
apiRouter.use('/workspaces/:workspaceId/projects/:projectId/tasks', tasksRouter);
apiRouter.use('/workspaces/:workspaceId/projects/:projectId/labels', projectLabelsRouter);
apiRouter.use('/workspaces/:workspaceId/projects/:projectId/milestones', milestonesRouter);
apiRouter.use('/workspaces/:workspaceId/projects/:projectId/calendar', projectCalendarRouter);
apiRouter.use('/workspaces/:workspaceId/project-templates', projectTemplatesRouter);
apiRouter.use('/workspaces/:workspaceId/projects', projectsRouter);
apiRouter.use('/workspaces/:workspaceId/search', searchRouter);
apiRouter.use('/workspaces/:workspaceId/me', myWorkRouter);
apiRouter.use('/workspaces/:workspaceId/saved-views', savedViewsRouter);
apiRouter.use('/workspaces/:workspaceId/analytics', analyticsRouter);
apiRouter.use('/workspaces/:workspaceId/audit-logs', auditLogsRouter);
apiRouter.use('/workspaces/:workspaceId/chat', chatRouter);
apiRouter.use('/workspaces/:workspaceId/calendar', workspaceCalendarRouter);
apiRouter.use('/workspaces', workspacesRouter);
apiRouter.use('/invitations', invitationsRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.get('/me', requireAuth, ...authController.me);
