import type { RouteObject } from 'react-router';
import { AppShell } from '@/components/layout/app-shell';
import { PublicLayout } from '@/components/layout/public-layout';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { DashboardPage } from '@/pages/dashboard-page';
import { ProfilePage } from '@/pages/profile-page';
import { WorkspaceCreatePage } from '@/pages/workspace-create-page';
import { MembersPage } from '@/pages/members-page';
import { WorkspaceSettingsPage } from '@/pages/workspace-settings-page';
import { WorkspaceAuditLogsPage } from '@/pages/workspace-audit-logs-page';
import { ProjectsPage } from '@/pages/projects-page';
import { ProjectCreatePage } from '@/pages/project-create-page';
import { ProjectDetailPage } from '@/pages/project-detail-page';
import { TaskDetailPage } from '@/pages/task-detail-page';
import { TaskListPage } from '@/pages/task-list-page';
import { TaskBoardPage } from '@/pages/task-board-page';
import { NotificationsPage } from '@/pages/notifications-page';
import { SearchPage } from '@/pages/search-page';
import { MyWorkPage } from '@/pages/my-work-page';
import { WorkspaceAnalyticsPage } from '@/pages/workspace-analytics-page';
import { WorkspaceCalendarPage } from '@/pages/workspace-calendar-page';
import { ProjectCalendarPage } from '@/pages/project-calendar-page';
import { ProjectTemplatesPage } from '@/pages/project-templates-page';
import { ChatPage } from '@/pages/chat-page';
import { AcceptInvitationPage } from '@/pages/accept-invitation-page';
import { ForgotPasswordPage } from '@/pages/forgot-password-page';
import { LandingPage } from '@/pages/landing-page';
import { LoginPage } from '@/pages/login-page';
import { NotFoundPage } from '@/pages/not-found-page';
import { RegisterPage } from '@/pages/register-page';
import { ResetPasswordPage } from '@/pages/reset-password-page';
import { RouteErrorPage } from '@/pages/route-error-page';
import { VerifyEmailPage } from '@/pages/verify-email-page';
import { VerifyEmailChangePage } from '@/pages/verify-email-change-page';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <LandingPage /> }],
  },
  {
    path: '/login',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <LoginPage /> }],
  },
  {
    path: '/register',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <RegisterPage /> }],
  },
  {
    path: '/forgot-password',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <ForgotPasswordPage /> }],
  },
  {
    path: '/reset-password',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <ResetPasswordPage /> }],
  },
  {
    path: '/verify-email',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <VerifyEmailPage /> }],
  },
  {
    path: '/verify-email-change',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <VerifyEmailChangePage /> }],
  },
  {
    path: '/accept-invitation',
    element: <PublicLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ index: true, element: <AcceptInvitationPage /> }],
  },
  {
    path: '/app',
    element: <ProtectedRoute />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: '',
        element: <AppShell />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'profile', element: <ProfilePage /> },
          { path: 'notifications', element: <NotificationsPage /> },
          { path: 'search', element: <SearchPage /> },
          { path: 'my-work', element: <MyWorkPage /> },
          { path: 'analytics', element: <WorkspaceAnalyticsPage /> },
          { path: 'calendar', element: <WorkspaceCalendarPage /> },
          { path: 'chat', element: <ChatPage /> },
          { path: 'project-templates', element: <ProjectTemplatesPage /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'projects/new', element: <ProjectCreatePage /> },
          { path: 'project-templates', element: <ProjectTemplatesPage /> },
          { path: 'projects/:projectId', element: <ProjectDetailPage /> },
          { path: 'projects/:projectId/board', element: <TaskBoardPage /> },
          { path: 'projects/:projectId/tasks', element: <TaskListPage /> },
          { path: 'projects/:projectId/calendar', element: <ProjectCalendarPage /> },
          { path: 'projects/:projectId/tasks/:taskId', element: <TaskDetailPage /> },
          { path: 'workspaces/new', element: <WorkspaceCreatePage /> },
          { path: 'workspaces/:workspaceId/settings', element: <WorkspaceSettingsPage /> },
          { path: 'workspaces/:workspaceId/audit-logs', element: <WorkspaceAuditLogsPage /> },
          { path: 'workspaces/:workspaceId/members', element: <MembersPage /> },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
];
