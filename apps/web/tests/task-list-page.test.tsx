import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskListPage } from '@/pages/task-list-page';
import { SelectedWorkspaceProvider } from '@/features/workspaces/selected-workspace-context';
import { getProject } from '@/features/projects/project-api';
import { listTasks } from '@/features/projects/task-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectMembers } from '@/features/projects/project-membership-api';
import type { ProjectLabel } from '@/types/project-label';
import type { ProjectMember, ProjectSummary, WorkflowStatus } from '@/types/project';
import type { TaskListItem } from '@/types/task';

vi.mock('@/features/projects/project-api', () => ({
  getProject: vi.fn(),
}));

vi.mock('@/features/projects/task-api', () => ({
  listTasks: vi.fn(),
}));

vi.mock('@/features/projects/workflow-status-api', () => ({
  listWorkflowStatuses: vi.fn(),
}));

vi.mock('@/features/projects/project-label-api', () => ({
  listProjectLabels: vi.fn(),
}));

vi.mock('@/features/projects/project-membership-api', () => ({
  listProjectMembers: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const getProjectMock = vi.mocked(getProject);
const listTasksMock = vi.mocked(listTasks);
const listWorkflowStatusesMock = vi.mocked(listWorkflowStatuses);
const listProjectLabelsMock = vi.mocked(listProjectLabels);
const listProjectMembersMock = vi.mocked(listProjectMembers);

function project(): ProjectSummary {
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
  };
}

const status: WorkflowStatus = {
  id: 'st1',
  projectId: 'p1',
  key: 'IN_PROGRESS',
  name: 'In Progress',
  category: 'IN_PROGRESS',
  color: '#2563eb',
  position: 1,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const label: ProjectLabel = {
  id: 'lb1',
  projectId: 'p1',
  name: 'backend',
  color: '#16a34a',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const member: ProjectMember = {
  id: 'pm1',
  projectId: 'p1',
  userId: 'u1',
  role: 'CONTRIBUTOR',
  status: 'ACTIVE',
  user: { id: 'u1', displayName: 'Grace', email: 'grace@example.com' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function taskItem(overrides: Partial<TaskListItem> = {}): TaskListItem {
  return {
    id: 't1',
    workspaceId: 'ws_1',
    projectId: 'p1',
    key: 'ALPHA-1',
    title: 'Fix login',
    statusId: status.id,
    status: {
      id: status.id,
      key: status.key,
      name: status.name,
      category: status.category,
      color: status.color,
    },
    createdBy: { id: 'u1', displayName: 'Ada' },
    assigneeId: 'u1',
    assignee: { id: 'u1', displayName: 'Grace' },
    priority: 'HIGH',
    startDate: null,
    dueDate: '2026-06-10',
    estimate: 3,
    labels: [{ id: label.id, name: label.name, color: label.color }],
    parentTaskId: null,
    milestoneId: null,
    milestone: null,
    archivedAt: null,
    createdAt: '2026-06-01T10:00:00.000Z',
    updatedAt: '2026-06-02T08:30:00.000Z',
    ...overrides,
  };
}

function renderPage(search = '?workspaceId=ws_1') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: '/app/projects/:projectId/tasks', element: <TaskListPage /> }],
    { initialEntries: [`/app/projects/p1/tasks${search}`] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <SelectedWorkspaceProvider>
        <RouterProvider router={router} />
      </SelectedWorkspaceProvider>
    </QueryClientProvider>,
  );
  return { router };
}

beforeEach(() => {
  window.localStorage.setItem('taskforge:selectedWorkspaceId', 'ws_1');
  getProjectMock.mockResolvedValue({
    project: project(),
    access: {
      workspaceRole: 'MEMBER',
      projectRole: 'CONTRIBUTOR',
      canRead: true,
      canManageProject: false,
      canManageMembers: false,
    },
  });
  listTasksMock.mockResolvedValue({
    items: [taskItem()],
    page: 1,
    limit: 20,
    total: 1,
  });
  listWorkflowStatusesMock.mockResolvedValue({ items: [status] });
  listProjectLabelsMock.mockResolvedValue({ items: [label], page: 1, limit: 20, total: 1 });
  listProjectMembersMock.mockResolvedValue({
    items: [member],
    page: 1,
    limit: 20,
    total: 1,
  });
});

afterEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('task list page', () => {
  it('F1: renders rows, count text, and a loading state', async () => {
    listTasksMock.mockResolvedValueOnce({
      items: [taskItem(), taskItem({ id: 't2', key: 'ALPHA-2', title: 'Ship list' })],
      page: 1,
      limit: 20,
      total: 2,
    });
    renderPage();

    expect(await screen.findByRole('link', { name: 'Fix login' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ship list' })).toBeInTheDocument();
    expect(screen.getByText('Showing 1–2 of 2 tasks')).toBeInTheDocument();
    expect(screen.getByText('ALPHA-1')).toBeInTheDocument();
    expect(screen.getAllByText('In Progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Grace').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('F1: shows a loading state while the list request is pending', async () => {
    listTasksMock.mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    expect(await screen.findByText('Alpha Project tasks')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Loading tasks…'));
  });

  it('F2: updates the URL and API query for every filter with page reset', async () => {
    const { router } = renderPage();
    await screen.findByRole('link', { name: 'Fix login' });
    await screen.findByRole('option', { name: 'In Progress' });
    await screen.findByRole('option', { name: 'backend' });
    await screen.findByRole('option', { name: 'Grace' });

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'login' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'st1' } });
    fireEvent.change(screen.getByLabelText('Assignee'), { target: { value: 'u1' } });
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'HIGH' } });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'lb1' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: 'OVERDUE' } });
    fireEvent.change(screen.getByLabelText('Archived'), { target: { value: 'ALL' } });

    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith('ws_1', 'p1', {
        page: 1,
        limit: 20,
        q: 'login',
        statusId: 'st1',
        assigneeId: 'u1',
        priority: 'HIGH',
        labelId: 'lb1',
        due: 'OVERDUE',
        archived: 'ALL',
        sort: 'updatedAt',
        direction: 'desc',
      }),
    );

    const search = router.state.location.search;
    expect(search).toContain('q=login');
    expect(search).toContain('statusId=st1');
    expect(search).toContain('assigneeId=u1');
    expect(search).toContain('priority=HIGH');
    expect(search).toContain('labelId=lb1');
    expect(search).toContain('due=OVERDUE');
    expect(search).toContain('archived=ALL');
    expect(search).not.toContain('page=');
  });

  it('F3: sorts via header, select, and direction toggle with aria-sort', async () => {
    renderPage();
    await screen.findByRole('link', { name: 'Fix login' });

    const updatedHeader = screen.getByRole('columnheader', { name: /updated/i });
    expect(updatedHeader).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(screen.getByRole('button', { name: /updated/i }));
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        'ws_1',
        'p1',
        expect.objectContaining({ sort: 'updatedAt', direction: 'asc', page: 1 }),
      ),
    );
    expect(await screen.findByRole('columnheader', { name: /updated/i })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );

    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'key' } });
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        'ws_1',
        'p1',
        expect.objectContaining({ sort: 'key', direction: 'asc' }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: /sort direction: ascending/i }));
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        'ws_1',
        'p1',
        expect.objectContaining({ sort: 'key', direction: 'desc' }),
      ),
    );
  });

  it('F4: pages forward and backward and disables controls at bounds', async () => {
    listTasksMock.mockImplementation((_workspace, _project, filters) =>
      Promise.resolve({
        items: [taskItem()],
        page: filters?.page ?? 1,
        limit: 20,
        total: 45,
      }),
    );
    renderPage();
    await screen.findByRole('link', { name: 'Fix login' });

    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        'ws_1',
        'p1',
        expect.objectContaining({ page: 2 }),
      ),
    );
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        'ws_1',
        'p1',
        expect.objectContaining({ page: 1 }),
      ),
    );
  });

  it('F4: handles an out-of-range page safely', async () => {
    listTasksMock.mockResolvedValueOnce({ items: [], page: 999, limit: 20, total: 45 });
    renderPage('?workspaceId=ws_1&page=999');

    expect(await screen.findByText('No tasks on this page')).toBeInTheDocument();
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('F5: distinguishes an empty project from a no-match search', async () => {
    listTasksMock.mockResolvedValueOnce({ items: [], page: 1, limit: 20, total: 0 });
    renderPage();
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
  });

  it('F5: reset clears active filters and returns to the default query', async () => {
    listTasksMock.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });
    const { router } = renderPage('?workspaceId=ws_1&q=zzz&archived=ALL');
    expect(await screen.findByText('No tasks match these filters')).toBeInTheDocument();

    const resetButtons = screen.getAllByRole('button', { name: 'Reset filters' });
    fireEvent.click(resetButtons[resetButtons.length - 1]!);

    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith('ws_1', 'p1', {
        page: 1,
        limit: 20,
        archived: 'ACTIVE',
        sort: 'updatedAt',
        direction: 'desc',
      }),
    );
    expect(router.state.location.search).not.toContain('q=');
    expect(router.state.location.search).not.toContain('archived=');
  });

  it('F6: retries after an error and refetches the list', async () => {
    listTasksMock.mockRejectedValueOnce(new Error('network'));
    renderPage();

    const retry = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(retry);

    expect(await screen.findByRole('link', { name: 'Fix login' })).toBeInTheDocument();
    expect(listTasksMock).toHaveBeenCalledTimes(2);
  });

  it('F6: ignores malformed URL values and still loads the default query', async () => {
    renderPage(
      '?workspaceId=ws_1&priority=CRITICAL&due=LATER&sort=title&direction=sideways&page=-4',
    );
    await screen.findByRole('link', { name: 'Fix login' });

    expect(listTasksMock).toHaveBeenLastCalledWith('ws_1', 'p1', {
      page: 1,
      limit: 20,
      archived: 'ACTIVE',
      sort: 'updatedAt',
      direction: 'desc',
    });
  });

  it('F7: marks archived rows and exposes no write controls', async () => {
    listTasksMock.mockResolvedValueOnce({
      items: [taskItem({ archivedAt: '2026-06-03T00:00:00.000Z' })],
      page: 1,
      limit: 20,
      total: 1,
    });
    renderPage();

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Archived')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /new task|create task|edit task|archive task/i }),
    ).not.toBeInTheDocument();
  });
});
