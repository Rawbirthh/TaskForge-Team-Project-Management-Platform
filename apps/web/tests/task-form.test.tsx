import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskForm } from '@/components/tasks/task-form';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectMembers } from '@/features/projects/project-membership-api';
import { createTask, updateTask } from '@/features/projects/task-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { ApiError } from '@/lib/api-client';
import type { ProjectLabel } from '@/types/project-label';
import type { ProjectMember, WorkflowStatus, WorkflowStatusCategory } from '@/types/project';
import type { Task } from '@/types/task';

vi.mock('@/features/projects/task-api', () => ({
  createTask: vi.fn(),
  updateTask: vi.fn(),
  archiveTask: vi.fn(),
  restoreTask: vi.fn(),
}));

vi.mock('@/features/projects/workflow-status-api', () => ({
  listWorkflowStatuses: vi.fn(),
}));

vi.mock('@/features/projects/project-membership-api', () => ({
  listProjectMembers: vi.fn(),
  addProjectMember: vi.fn(),
  updateProjectMember: vi.fn(),
  removeProjectMember: vi.fn(),
}));

vi.mock('@/features/projects/project-label-api', () => ({
  listProjectLabels: vi.fn(),
  createProjectLabel: vi.fn(),
  updateProjectLabel: vi.fn(),
  deleteProjectLabel: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const createTaskMock = vi.mocked(createTask);
const updateTaskMock = vi.mocked(updateTask);
const listWorkflowStatusesMock = vi.mocked(listWorkflowStatuses);
const listProjectMembersMock = vi.mocked(listProjectMembers);
const listProjectLabelsMock = vi.mocked(listProjectLabels);

function status(
  id: string,
  name: string,
  category: WorkflowStatusCategory,
  position: number,
): WorkflowStatus {
  return {
    id,
    projectId: 'p1',
    key: name.toUpperCase(),
    name,
    category,
    color: null,
    position,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  };
}

function member(userId: string, displayName: string): ProjectMember {
  return {
    id: `m_${userId}`,
    projectId: 'p1',
    userId,
    role: 'CONTRIBUTOR',
    status: 'ACTIVE',
    user: { id: userId, displayName, email: `${userId}@example.com` },
    createdAt: '',
    updatedAt: '',
  };
}

function label(id: string, name: string): ProjectLabel {
  return {
    id,
    projectId: 'p1',
    name,
    color: '#2563eb',
    createdAt: '',
    updatedAt: '',
  };
}

function task(overrides: Partial<Task> = {}): Task {
  const base: Task = {
    id: 't1',
    workspaceId: 'ws_1',
    projectId: 'p1',
    key: 'ALPHA-1',
    title: 'Original title',
    description: null,
    statusId: 's2',
    status: {
      id: 's2',
      key: 'PROGRESS',
      name: 'In Progress',
      category: 'IN_PROGRESS',
      color: null,
    },
    createdBy: { id: 'u1', displayName: 'Ada' },
    assigneeId: null,
    assignee: null,
    priority: 'MEDIUM',
    startDate: null,
    dueDate: null,
    estimate: null,
    labels: [],
    parentTaskId: null,
    milestoneId: null,
    milestone: null,
    parent: null,
    subtaskProgress: { total: 0, completed: 0 },
    dependencySummary: { blockedByIncompleteCount: 0, blockingCount: 0 },
    commentCount: 0,
    watcherCount: 0,
    isWatching: false,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  return { ...base, ...overrides };
}

function renderForm(content: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: '/app/projects/:projectId', element: content },
      { path: '/app/projects/:projectId/tasks/:taskId', element: <p>Task detail placeholder</p> },
    ],
    { initialEntries: ['/app/projects/p1'] },
  );
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

beforeEach(() => {
  listWorkflowStatusesMock.mockResolvedValue({
    items: [
      status('s2', 'In Progress', 'IN_PROGRESS', 2),
      status('s3', 'Done', 'DONE', 3),
      status('s1', 'Backlog', 'TODO', 1),
    ],
  });
  listProjectMembersMock.mockResolvedValue({
    items: [member('u2', 'Grace'), member('u3', 'Linus')],
    page: 1,
    limit: 50,
    total: 2,
  });
  listProjectLabelsMock.mockResolvedValue({
    items: [label('l1', 'Bug'), label('l2', 'Design')],
    page: 1,
    limit: 50,
    total: 2,
  });
  createTaskMock.mockResolvedValue({ task: task() });
  updateTaskMock.mockResolvedValue({ task: task() });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('task form', () => {
  it('preselects the first active TODO and navigates to detail after create', async () => {
    const { queryClient } = renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    expect(await screen.findByLabelText('Title')).toBeInTheDocument();
    expect(await screen.findByRole('combobox', { name: 'Status' })).toHaveValue('s1');

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Draft spec' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Some notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => {
      expect(createTaskMock).toHaveBeenCalledWith('ws_1', 'p1', {
        title: 'Draft spec',
        description: 'Some notes',
        statusId: 's1',
        priority: 'MEDIUM',
      });
    });
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['task', 'ws_1', 'p1'] }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['project-overview', 'ws_1', 'p1'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['project', 'ws_1', 'p1'] });
    expect(await screen.findByText('Task detail placeholder')).toBeInTheDocument();
  });

  it('renders all metadata controls with accessible labels', async () => {
    renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    expect(await screen.findByRole('combobox', { name: 'Assignee' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveValue('MEDIUM');
    expect(screen.getByLabelText('Start date')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('Due date')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('Estimate')).toHaveAttribute('type', 'number');
    expect(screen.getByLabelText('Estimate')).toHaveAttribute('min', '0');
    expect(screen.getByLabelText('Estimate')).toHaveAttribute('max', '100');
    expect(screen.getByLabelText('Estimate')).toHaveAttribute('step', '1');
    expect(screen.getByRole('group', { name: 'Labels' })).toBeInTheDocument();

    expect(await screen.findByRole('option', { name: 'Grace' })).toHaveValue('u2');
    expect(screen.getByRole('option', { name: 'Urgent' })).toHaveValue('URGENT');
    expect(screen.getByRole('checkbox', { name: 'Bug' })).toBeInTheDocument();
    expect(listProjectMembersMock).toHaveBeenCalledWith('ws_1', 'p1', 1, 50, {
      status: 'ACTIVE',
    });
    expect(listProjectLabelsMock).toHaveBeenCalledWith('ws_1', 'p1', { page: 1, limit: 50 });
  });

  it('submits metadata with stable machine values and clears on edit', async () => {
    renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    await screen.findByRole('option', { name: 'Grace' });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Draft spec' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Assignee' }), {
      target: { value: 'u2' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Priority' }), {
      target: { value: 'URGENT' },
    });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-03-01' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-03-05' } });
    fireEvent.change(screen.getByLabelText('Estimate'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bug' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => {
      expect(createTaskMock).toHaveBeenCalledWith('ws_1', 'p1', {
        title: 'Draft spec',
        statusId: 's1',
        assigneeId: 'u2',
        priority: 'URGENT',
        startDate: '2026-03-01',
        dueDate: '2026-03-05',
        estimate: 5,
        labelIds: ['l1'],
      });
    });
  });

  it('guards against double submission while a create is pending', async () => {
    let resolveCreate: ((value: { task: Task }) => void) | undefined;
    createTaskMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve;
      }),
    );

    renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    fireEvent.change(await screen.findByLabelText('Title'), {
      target: { value: 'Draft spec' },
    });

    const submit = screen.getByRole('button', { name: 'Create task' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(createTaskMock).toHaveBeenCalledTimes(1));
    expect(submit).toBeDisabled();

    resolveCreate?.({ task: task() });
  });

  it('shows API field errors next to the matching controls', async () => {
    createTaskMock.mockRejectedValueOnce(
      new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', {
        details: [
          { path: 'title', message: 'Title is too long', code: 'custom' },
          { path: 'statusId', message: 'Status is not active', code: 'custom' },
          { path: 'assigneeId', message: 'Assignee is not eligible', code: 'custom' },
          { path: 'priority', message: 'Invalid priority', code: 'custom' },
          { path: 'estimate', message: 'Estimate is out of range', code: 'custom' },
        ],
      }),
    );

    renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Draft spec' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));

    expect((await screen.findAllByText('Title is too long')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Status is not active')).toBeInTheDocument();
    expect(screen.getByText('Assignee is not eligible')).toBeInTheDocument();
    expect(screen.getByText('Invalid priority')).toBeInTheDocument();
    expect(screen.getByText('Estimate is out of range')).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(screen.getByRole('combobox', { name: 'Assignee' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(createTaskMock).toHaveBeenCalledTimes(1);
  });

  it('validates the date order locally before submitting', async () => {
    renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Draft spec' } });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-03-10' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-03-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));

    expect(
      await screen.findByText('Due date must not be before the start date.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Due date')).toHaveAttribute('aria-invalid', 'true');
    expect(createTaskMock).not.toHaveBeenCalled();
  });

  it('edits an existing task with explicit clears and without navigating away', async () => {
    renderForm(
      <TaskForm
        workspaceId="ws_1"
        projectId="p1"
        task={task({
          assigneeId: 'u2',
          assignee: { id: 'u2', displayName: 'Grace' },
          priority: 'HIGH',
          startDate: '2026-03-01',
          dueDate: '2026-03-05',
          estimate: 8,
          labels: [label('l1', 'Bug')],
        })}
        submitLabel="Save task"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit task' }));
    await screen.findByRole('option', { name: 'Grace' });
    expect(screen.getByRole('combobox', { name: 'Assignee' })).toHaveValue('u2');
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveValue('HIGH');
    expect(screen.getByLabelText('Estimate')).toHaveValue(8);
    expect(screen.getByRole('checkbox', { name: 'Bug' })).toBeChecked();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Renamed title' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Assignee' }), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText('Estimate'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bug' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save task' }));

    await waitFor(() => {
      expect(updateTaskMock).toHaveBeenCalledWith('ws_1', 'p1', 't1', {
        title: 'Renamed title',
        description: null,
        statusId: 's2',
        assigneeId: null,
        priority: 'HIGH',
        startDate: '2026-03-01',
        dueDate: '2026-03-05',
        estimate: null,
        labelIds: [],
      });
    });
    expect(screen.queryByText('Task detail placeholder')).not.toBeInTheDocument();
  });
});
