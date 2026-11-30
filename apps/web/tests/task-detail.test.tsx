import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskDetailPage } from '@/pages/task-detail-page';
import { SelectedWorkspaceProvider } from '@/features/workspaces/selected-workspace-context';
import { getProject } from '@/features/projects/project-api';
import { archiveTask, getTask, restoreTask, updateTask } from '@/features/projects/task-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { ApiError } from '@/lib/api-client';
import type { ProjectAccess, ProjectSummary, WorkflowStatus } from '@/types/project';
import type { Task } from '@/types/task';

vi.mock('@/features/projects/project-api', () => ({
  getProject: vi.fn(),
  getProjectOverview: vi.fn(),
}));

vi.mock('@/features/projects/task-api', () => ({
  getTask: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  archiveTask: vi.fn(),
  restoreTask: vi.fn(),
}));

vi.mock('@/features/projects/workflow-status-api', () => ({
  listWorkflowStatuses: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const getTaskMock = vi.mocked(getTask);
const getProjectMock = vi.mocked(getProject);
const updateTaskMock = vi.mocked(updateTask);
const archiveTaskMock = vi.mocked(archiveTask);
const restoreTaskMock = vi.mocked(restoreTask);
const listWorkflowStatusesMock = vi.mocked(listWorkflowStatuses);

function task(overrides: Partial<Task> = {}): Task {
  const base: Task = {
    id: 't1',
    workspaceId: 'ws_1',
    projectId: 'p1',
    key: 'ALPHA-1',
    title: 'Draft the spec',
    description: 'Plain text description',
    statusId: 's1',
    status: {
      id: 's1',
      key: 'TODO',
      name: 'Backlog',
      category: 'TODO',
      color: '#123456',
    },
    createdBy: { id: 'u1', displayName: 'Ada' },
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  return { ...base, ...overrides };
}

function project(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  const base: ProjectSummary = {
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
  };
  return { ...base, ...overrides };
}

function access(overrides: Partial<ProjectAccess> = {}): ProjectAccess {
  const base: ProjectAccess = {
    workspaceRole: 'ADMIN',
    projectRole: 'MANAGER',
    canRead: true,
    canManageProject: true,
    canManageMembers: true,
  };
  return { ...base, ...overrides };
}

function renderPage(initialEntry = '/app/projects/p1/tasks/t1?workspaceId=ws_1') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [{ path: '/app/projects/:projectId/tasks/:taskId', element: <TaskDetailPage /> }],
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

beforeEach(() => {
  window.localStorage.setItem('taskforge:selectedWorkspaceId', 'ws_1');
  getTaskMock.mockResolvedValue({ task: task() });
  getProjectMock.mockResolvedValue({ project: project(), access: access() });
  const statuses: WorkflowStatus[] = [
    {
      id: 's1',
      projectId: 'p1',
      key: 'TODO',
      name: 'Backlog',
      category: 'TODO',
      color: null,
      position: 1,
      isActive: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 's3',
      projectId: 'p1',
      key: 'DONE',
      name: 'Done',
      category: 'DONE',
      color: null,
      position: 3,
      isActive: true,
      createdAt: '',
      updatedAt: '',
    },
  ];
  listWorkflowStatusesMock.mockResolvedValue({ items: statuses });
  updateTaskMock.mockResolvedValue({ task: task() });
  archiveTaskMock.mockResolvedValue({ task: task({ archivedAt: '2026-01-03T00:00:00.000Z' }) });
  restoreTaskMock.mockResolvedValue({ task: task() });
});

afterEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('task detail page', () => {
  it('renders a loading skeleton while the task is pending', async () => {
    let resolveTask: ((value: { task: Task }) => void) | undefined;
    getTaskMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveTask = resolve;
      }),
    );

    renderPage();

    expect(await screen.findByText('Loading task…')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Draft the spec' })).not.toBeInTheDocument();
    resolveTask?.({ task: task() });
  });

  it('renders a not-found panel with a back link for 404', async () => {
    getTaskMock.mockRejectedValueOnce(
      new ApiError(404, 'TASK_NOT_FOUND', 'Task not found', { requestId: 'req_1' }),
    );

    renderPage();

    expect(await screen.findByRole('heading', { name: 'Task not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to project' })).toHaveAttribute(
      'href',
      '/app/projects/p1?workspaceId=ws_1',
    );
  });

  it('shows an error banner with a retry action', async () => {
    getTaskMock.mockRejectedValueOnce(new ApiError(500, 'UNKNOWN_ERROR', 'Server error'));

    renderPage();

    expect(await screen.findByText('Could not load task')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(getTaskMock).toHaveBeenCalledTimes(2));
  });

  it('hides edit controls and shows status as text for viewers', async () => {
    getProjectMock.mockResolvedValue({
      project: project(),
      access: access({
        workspaceRole: 'MEMBER',
        projectRole: 'VIEWER',
        canManageProject: false,
        canManageMembers: false,
      }),
    });

    renderPage();

    expect(await screen.findByRole('heading', { name: 'Draft the spec' })).toBeInTheDocument();
    expect(screen.getByText('Backlog · To do')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.getByText('You have read-only access to this task.')).toBeInTheDocument();
  });

  it('renders an archived task as read-only and restores it', async () => {
    getTaskMock.mockResolvedValue({
      task: task({ archivedAt: '2026-01-03T00:00:00.000Z' }),
    });

    renderPage();

    expect(await screen.findByText('This task is archived and read-only.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive task' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore task' }));
    await waitFor(() => expect(restoreTaskMock).toHaveBeenCalledWith('ws_1', 'p1', 't1'));
  });

  it('confirms archive before calling the API', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Archive task' }));
    expect(await screen.findByRole('heading', { name: 'Archive task?' })).toBeInTheDocument();
    expect(archiveTaskMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm archive' }));
    await waitFor(() => expect(archiveTaskMock).toHaveBeenCalledWith('ws_1', 'p1', 't1'));
  });

  it('changes status through the accessible select', async () => {
    renderPage();

    const select = await screen.findByRole('combobox', { name: 'Status' });
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue('s1');
    fireEvent.change(select, { target: { value: 's3' } });

    await waitFor(() => {
      expect(updateTaskMock).toHaveBeenCalledWith('ws_1', 'p1', 't1', { statusId: 's3' });
    });
  });
});
