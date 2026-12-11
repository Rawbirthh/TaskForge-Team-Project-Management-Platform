import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectDetailPage } from '@/pages/project-detail-page';
import { SelectedWorkspaceProvider } from '@/features/workspaces/selected-workspace-context';
import {
  archiveProject,
  getProjectOverview,
  restoreProject,
  updateProject,
} from '@/features/projects/project-api';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectActivity } from '@/features/projects/project-activity-api';
import { getWorkspace } from '@/features/workspaces/workspace-api';
import { ApiError } from '@/lib/api-client';
import type { ProjectSummary } from '@/types/project';

vi.mock('@/features/projects/project-api', () => ({
  getProjectOverview: vi.fn(),
  updateProject: vi.fn(),
  archiveProject: vi.fn(),
  restoreProject: vi.fn(),
}));

vi.mock('@/features/workspaces/workspace-api', () => ({
  getWorkspace: vi.fn(),
}));

vi.mock('@/features/projects/project-label-api', () => ({
  listProjectLabels: vi.fn(),
  createProjectLabel: vi.fn(),
  updateProjectLabel: vi.fn(),
  deleteProjectLabel: vi.fn(),
}));

vi.mock('@/features/projects/project-activity-api', () => ({
  listProjectActivity: vi.fn(),
}));

vi.mock('@/components/analytics/project-analytics-panel', () => ({
  ProjectAnalyticsPanel: () => <div data-testid="analytics-panel" />,
}));
vi.mock('@/components/projects/project-activity-feed', () => ({
  ProjectActivityFeed: () => <div data-testid="activity-feed" />,
}));
vi.mock('@/components/projects/workflow-statuses-panel', () => ({
  WorkflowStatusesPanel: () => <div data-testid="workflow-panel" />,
}));
vi.mock('@/components/projects/project-members-panel', () => ({
  ProjectMembersPanel: () => <div data-testid="members-panel" />,
}));
vi.mock('@/components/projects/project-milestones-panel', () => ({
  ProjectMilestonesPanel: () => <div data-testid="milestones-panel" />,
}));
vi.mock('@/components/projects/project-task-recurrences-panel', () => ({
  ProjectTaskRecurrencesPanel: () => <div data-testid="recurrences-panel" />,
}));
vi.mock('@/components/projects/project-templates-panel', () => ({
  ProjectTemplatesPanel: () => <div data-testid="templates-panel" />,
}));

vi.mock('@/features/projects/milestone-api', () => ({
  listMilestones: vi.fn().mockResolvedValue({ items: [], page: 1, limit: 5, total: 0 }),
  createMilestone: vi.fn(),
  updateMilestone: vi.fn(),
  completeMilestone: vi.fn(),
  archiveMilestone: vi.fn(),
  reopenMilestone: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const getProjectOverviewMock = vi.mocked(getProjectOverview);
const updateProjectMock = vi.mocked(updateProject);
const archiveProjectMock = vi.mocked(archiveProject);
const restoreProjectMock = vi.mocked(restoreProject);
const getWorkspaceMock = vi.mocked(getWorkspace);
const listProjectLabelsMock = vi.mocked(listProjectLabels);
const listProjectActivityMock = vi.mocked(listProjectActivity);

function project(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  const base: ProjectSummary = {
    id: 'p1',
    workspaceId: 'ws_1',
    key: 'ALPHA',
    name: 'Alpha Project',
    description: null,
    visibility: 'WORKSPACE',
    status: 'ACTIVE',
    startDate: '2026-01-02',
    targetDate: '2026-02-03',
    createdBy: { id: 'u1', displayName: 'Ada' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    archivedAt: null,
  };
  return { ...base, ...overrides };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: '/app/projects/:projectId', element: <ProjectDetailPage /> }],
    {
      initialEntries: ['/app/projects/p1'],
    },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <SelectedWorkspaceProvider>
        <RouterProvider router={router} />
      </SelectedWorkspaceProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem('taskforge:selectedWorkspaceId', 'ws_1');
  listProjectLabelsMock.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });
  listProjectActivityMock.mockResolvedValue({
    items: [],
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  getWorkspaceMock.mockResolvedValue({
    workspace: {
      id: 'ws_1',
      name: 'Acme',
      slug: 'acme',
      description: null,
      logoUrl: null,
      createdAt: '',
      updatedAt: '',
    },
    membership: { id: 'm1', role: 'OWNER', status: 'ACTIVE' },
  });
  getProjectOverviewMock.mockResolvedValue({
    overview: {
      project: project(),
      access: {
        workspaceRole: 'OWNER',
        projectRole: 'MANAGER',
        canRead: true,
        canManageProject: true,
        canManageMembers: true,
      },
      memberSummary: {
        activeTotal: 1,
        byRole: { MANAGER: 1, CONTRIBUTOR: 0, VIEWER: 0 },
        removedTotal: 0,
      },
      taskSummary: {
        available: true,
        total: 3,
        byStatus: { BACKLOG: 2, DONE: 1 },
        overdue: 1,
        dueSoon: 1,
      },
      lastUpdatedAt: '2026-01-02T00:00:00.000Z',
    },
  });
  updateProjectMock.mockResolvedValue({
    project: project({ name: 'Renamed' }),
    access: {
      workspaceRole: 'OWNER',
      projectRole: 'MANAGER',
      canRead: true,
      canManageProject: true,
      canManageMembers: true,
    },
  });
  archiveProjectMock.mockResolvedValue({
    project: project({ status: 'ARCHIVED' }),
    access: {
      workspaceRole: 'OWNER',
      projectRole: 'MANAGER',
      canRead: true,
      canManageProject: true,
      canManageMembers: true,
    },
  });
  restoreProjectMock.mockResolvedValue({
    project: project(),
    access: {
      workspaceRole: 'OWNER',
      projectRole: 'MANAGER',
      canRead: true,
      canManageProject: true,
      canManageMembers: true,
    },
  });
});

afterEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('project detail page', () => {
  it('renders the label panel only for project managers', { retry: 2 }, async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Labels' }, { timeout: 10000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add label' })).toBeInTheDocument();
    expect(listProjectLabelsMock).toHaveBeenCalled();
  });

  it('hides edit and lifecycle actions from members', async () => {
    getWorkspaceMock.mockResolvedValue({
      workspace: {
        id: 'ws_1',
        name: 'Acme',
        slug: 'acme',
        description: null,
        logoUrl: null,
        createdAt: '',
        updatedAt: '',
      },
      membership: { id: 'm2', role: 'MEMBER', status: 'ACTIVE' },
    });
    getProjectOverviewMock.mockResolvedValue({
      overview: {
        project: project(),
        access: {
          workspaceRole: 'MEMBER',
          projectRole: null,
          canRead: true,
          canManageProject: false,
          canManageMembers: false,
        },
        memberSummary: {
          activeTotal: 1,
          byRole: { MANAGER: 1, CONTRIBUTOR: 0, VIEWER: 0 },
          removedTotal: 0,
        },
        taskSummary: {
          available: true,
          total: 0,
          byStatus: {},
          overdue: 0,
          dueSoon: 0,
        },
        lastUpdatedAt: '2026-01-02T00:00:00.000Z',
      },
    });

    renderPage();

    expect(await screen.findByRole('heading', { name: 'Alpha Project' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Labels' })).not.toBeInTheDocument();
    expect(listProjectLabelsMock).not.toHaveBeenCalled();
  });

  it('archives and restores through the lifecycle actions', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Archive' });

    // The next getProject call is the post-mutation refetch triggered by invalidation.
    getProjectOverviewMock.mockResolvedValueOnce({
      overview: {
        project: project({ status: 'ARCHIVED', archivedAt: '2026-01-03T00:00:00.000Z' }),
        access: {
          workspaceRole: 'OWNER',
          projectRole: 'MANAGER',
          canRead: true,
          canManageProject: true,
          canManageMembers: true,
        },
        memberSummary: {
          activeTotal: 1,
          byRole: { MANAGER: 1, CONTRIBUTOR: 0, VIEWER: 0 },
          removedTotal: 0,
        },
        taskSummary: {
          available: true,
          total: 0,
          byStatus: {},
          overdue: 0,
          dueSoon: 0,
        },
        lastUpdatedAt: '2026-01-02T00:00:00.000Z',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(archiveProjectMock).toHaveBeenCalledWith('ws_1', 'p1'));

    expect(await screen.findByText('This project is archived and read-only.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore project' }));
    await waitFor(() => expect(restoreProjectMock).toHaveBeenCalledWith('ws_1', 'p1'));
  });

  it('links to the task list and renders real task summary counts', async () => {
    getProjectOverviewMock.mockResolvedValue({
      overview: {
        project: project(),
        access: {
          workspaceRole: 'OWNER',
          projectRole: 'MANAGER',
          canRead: true,
          canManageProject: true,
          canManageMembers: true,
        },
        memberSummary: {
          activeTotal: 1,
          byRole: { MANAGER: 1, CONTRIBUTOR: 0, VIEWER: 0 },
          removedTotal: 0,
        },
        taskSummary: {
          available: true,
          total: 5,
          byStatus: { BACKLOG: 3, DONE: 2 },
          overdue: 1,
          dueSoon: 2,
        },
        lastUpdatedAt: '2026-01-02T00:00:00.000Z',
      },
    });

    renderPage();

    expect(await screen.findByText('5 active tasks')).toBeInTheDocument();
    expect(screen.getByText('1 overdue')).toBeInTheDocument();
    expect(screen.getByText('2 due soon')).toBeInTheDocument();
    expect(screen.getByText('BACKLOG: 3')).toBeInTheDocument();
    expect(screen.getByText('DONE: 2')).toBeInTheDocument();
    expect(screen.queryByText('Tasks are not available yet.')).not.toBeInTheDocument();
    expect(screen.queryByText('Task list (coming soon)')).not.toBeInTheDocument();

    const listLink = screen.getByRole('link', { name: 'Task list' });
    expect(listLink).toHaveAttribute('href', '/app/projects/p1/tasks?workspaceId=ws_1');
    expect(screen.getByRole('link', { name: 'View all tasks' })).toHaveAttribute(
      'href',
      '/app/projects/p1/tasks?workspaceId=ws_1',
    );
  });

  it('saves details with calendar-date strings and shows API field errors', async () => {
    renderPage();
    await screen.findByLabelText('Name', { selector: '#project-name' });

    fireEvent.change(screen.getByLabelText('Name', { selector: '#project-name' }), {
      target: { value: 'Renamed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save project' }));

    await waitFor(() => {
      expect(updateProjectMock).toHaveBeenCalledWith('ws_1', 'p1', {
        name: 'Renamed',
        visibility: 'WORKSPACE',
        status: 'ACTIVE',
        description: null,
        startDate: '2026-01-02',
        targetDate: '2026-02-03',
      });
    });

    updateProjectMock.mockRejectedValueOnce(
      new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', {
        details: [
          {
            path: 'targetDate',
            message: 'Target date must not precede start date',
            code: 'custom',
          },
        ],
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save project' }));
    expect(
      (await screen.findAllByText('Target date must not precede start date')).length,
    ).toBeGreaterThan(0);
  });
});
