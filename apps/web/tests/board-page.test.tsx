import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskBoardPage } from '@/pages/task-board-page';
import { SelectedWorkspaceProvider } from '@/features/workspaces/selected-workspace-context';
import { getProject } from '@/features/projects/project-api';
import { getProjectBoard, updateTask } from '@/features/projects/task-api';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectMembers } from '@/features/projects/project-membership-api';
import type { ProjectAccess, ProjectSummary } from '@/types/project';
import type { ProjectLabel } from '@/types/project-label';
import type { ProjectMember } from '@/types/project';
import type { TaskBoardResponse, TaskListItem } from '@/types/task';

vi.mock('@/features/projects/project-api', () => ({ getProject: vi.fn() }));
vi.mock('@/features/projects/task-api', () => ({
  getProjectBoard: vi.fn(),
  updateTask: vi.fn(),
}));
vi.mock('@/features/projects/project-label-api', () => ({ listProjectLabels: vi.fn() }));
vi.mock('@/features/projects/project-membership-api', () => ({ listProjectMembers: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const getProjectMock = vi.mocked(getProject);
const getProjectBoardMock = vi.mocked(getProjectBoard);
const updateTaskMock = vi.mocked(updateTask);
const listProjectLabelsMock = vi.mocked(listProjectLabels);
const listProjectMembersMock = vi.mocked(listProjectMembers);

function project(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'p1',
    workspaceId: 'ws_1',
    key: 'ALPHA',
    name: 'Alpha Project',
    description: null,
    visibility: 'WORKSPACE',
    status: 'ACTIVE',
    startDate: null,
    targetDate: null,
    createdBy: { id: 'u1', displayName: 'Ada' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function projectAccess(overrides: Partial<ProjectAccess> = {}): ProjectAccess {
  return {
    workspaceRole: 'OWNER',
    projectRole: null,
    canReadProject: true,
    canManageProject: true,
    canWriteTask: true,
    ...overrides,
  } as ProjectAccess;
}

const label: ProjectLabel = {
  id: 'lb1',
  projectId: 'p1',
  name: 'backend',
  color: '#16a34a',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const member = {
  id: 'pm1',
  projectId: 'p1',
  userId: 'u2',
  role: 'CONTRIBUTOR',
  status: 'ACTIVE',
  source: 'DIRECT',
  createdByUserId: 'u1',
  removedByUserId: null,
  removedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  user: { id: 'u2', displayName: 'Grace', email: 'grace@example.com' },
} as unknown as ProjectMember;

function card(overrides: Partial<TaskListItem> = {}): TaskListItem {
  return {
    id: 't1',
    workspaceId: 'ws_1',
    projectId: 'p1',
    key: 'ALPHA-1',
    title: 'Ship board',
    statusId: 's2',
    status: {
      id: 's2',
      key: 'IN_PROGRESS',
      name: 'In Progress',
      category: 'IN_PROGRESS',
      color: '#2563eb',
    },
    createdBy: { id: 'u1', displayName: 'Ada' },
    assigneeId: 'u2',
    assignee: { id: 'u2', displayName: 'Grace' },
    priority: 'HIGH',
    startDate: null,
    dueDate: '2026-06-10',
    estimate: 3,
    labels: [{ id: 'lb1', name: 'backend', color: '#16a34a' }],
    parentTaskId: null,
    milestoneId: null,
    milestone: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function boardResponse(overrides: Partial<TaskBoardResponse> = {}): TaskBoardResponse {
  return {
    projectId: 'p1',
    limit: 20,
    total: 1,
    columns: [
      {
        status: {
          id: 's1',
          key: 'TODO',
          name: 'To Do',
          category: 'TODO',
          color: '#64748b',
          position: 1,
        },
        total: 0,
        items: [],
        hasMore: false,
      },
      {
        status: {
          id: 's2',
          key: 'IN_PROGRESS',
          name: 'In Progress',
          category: 'IN_PROGRESS',
          color: '#2563eb',
          position: 2,
        },
        total: 1,
        items: [card()],
        hasMore: false,
      },
    ],
    ...overrides,
  };
}

function renderPage(initialEntry = '/app/projects/p1/board?workspaceId=ws_1') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/app/projects/:projectId/board', element: <TaskBoardPage /> },
      { path: '/app/projects/:projectId/tasks', element: <div>Tasks page</div> },
      { path: '/app/projects/:projectId/tasks/:taskId', element: <div>Task detail</div> },
      { path: '/app/projects/:projectId', element: <div>Project detail</div> },
    ],
    { initialEntries: [initialEntry] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <SelectedWorkspaceProvider>
        <RouterProvider router={router} />
      </SelectedWorkspaceProvider>
    </QueryClientProvider>,
  );
}

describe('TaskBoardPage (Feature 17)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getProjectMock.mockResolvedValue({ project: project(), access: projectAccess() });
    getProjectBoardMock.mockResolvedValue(boardResponse());
    listProjectLabelsMock.mockResolvedValue({ items: [label], page: 1, limit: 100, total: 1 });
    listProjectMembersMock.mockResolvedValue({ items: [member], page: 1, limit: 100, total: 1 });
    updateTaskMock.mockResolvedValue({
      task: {
        ...card(),
        description: null,
        statusId: 's1',
        status: { id: 's1', key: 'TODO', name: 'To Do', category: 'TODO', color: '#64748b' },
        parent: null,
        subtaskProgress: { total: 0, completed: 0 },
        dependencySummary: { blockedByIncompleteCount: 0, blockingCount: 0 },
        commentCount: 0,
        watcherCount: 0,
        isWatching: false,
      },
    });
  });

  it('renders columns, counts, cards, and empty columns', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'To Do' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'In Progress' })).toBeInTheDocument();
    expect(screen.getByText(/1 matching task/)).toBeInTheDocument();
    expect(screen.getByText('ALPHA-1')).toBeInTheDocument();
    expect(screen.getByText('Ship board')).toBeInTheDocument();
    expect(screen.getAllByText('Grace').length).toBeGreaterThan(0);
    expect(screen.getAllByText('backend').length).toBeGreaterThan(0);
    expect(screen.getByText('2026-06-10')).toBeInTheDocument();
    expect(screen.getAllByText('No tasks in this status.').length).toBeGreaterThan(0);
  });

  it('changes a task status through the accessible select', async () => {
    renderPage();

    const select = await screen.findByLabelText('Move ALPHA-1 to status');
    fireEvent.change(select, { target: { value: 's1' } });

    await waitFor(() => {
      expect(updateTaskMock).toHaveBeenCalledWith('ws_1', 'p1', 't1', { statusId: 's1' });
    });
  });

  it('shows view-all link with preserved filters and hides controls for archived projects', async () => {
    getProjectMock.mockResolvedValue({
      project: project({ status: 'ARCHIVED', archivedAt: '2026-01-03T00:00:00.000Z' }),
      access: projectAccess(),
    });
    getProjectBoardMock.mockResolvedValue(
      boardResponse({
        total: 25,
        columns: [
          {
            status: {
              id: 's2',
              key: 'IN_PROGRESS',
              name: 'In Progress',
              category: 'IN_PROGRESS',
              color: '#2563eb',
              position: 2,
            },
            total: 25,
            items: [card()],
            hasMore: true,
          },
        ],
      }),
    );

    renderPage('/app/projects/p1/board?workspaceId=ws_1&priority=HIGH');

    expect(await screen.findByText('Project is archived')).toBeInTheDocument();
    expect(screen.queryByLabelText('Move ALPHA-1 to status')).not.toBeInTheDocument();
    const viewAll = screen.getByRole('link', { name: 'View all 25 in In Progress' });
    expect(viewAll).toHaveAttribute('href', expect.stringContaining('/app/projects/p1/tasks?'));
    expect(viewAll.getAttribute('href')).toContain('workspaceId=ws_1');
    expect(viewAll.getAttribute('href')).toContain('statusId=s2');
    expect(viewAll.getAttribute('href')).toContain('priority=HIGH');
  });

  it('renders a no-match state when filters return no tasks', async () => {
    getProjectBoardMock.mockResolvedValue(
      boardResponse({
        total: 0,
        columns: [
          {
            status: {
              id: 's1',
              key: 'TODO',
              name: 'To Do',
              category: 'TODO',
              color: '#64748b',
              position: 1,
            },
            total: 0,
            items: [],
            hasMore: false,
          },
        ],
      }),
    );

    renderPage('/app/projects/p1/board?workspaceId=ws_1&priority=HIGH');
    expect(await screen.findByText('No tasks match these filters')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Reset filters' }).length).toBeGreaterThan(0);
  });
});
