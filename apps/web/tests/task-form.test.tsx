import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskForm } from '@/components/tasks/task-form';
import { createTask, updateTask } from '@/features/projects/task-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { ApiError } from '@/lib/api-client';
import type { WorkflowStatus, WorkflowStatusCategory } from '@/types/project';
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

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const createTaskMock = vi.mocked(createTask);
const updateTaskMock = vi.mocked(updateTask);
const listWorkflowStatusesMock = vi.mocked(listWorkflowStatuses);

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
        ],
      }),
    );

    renderForm(<TaskForm workspaceId="ws_1" projectId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Draft spec' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));

    expect((await screen.findAllByText('Title is too long')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Status is not active')).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(createTaskMock).toHaveBeenCalledTimes(1);
  });

  it('edits an existing task without navigating away', async () => {
    renderForm(
      <TaskForm workspaceId="ws_1" projectId="p1" task={task()} submitLabel="Save task" />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit task' }));
    expect(await screen.findByRole('combobox', { name: 'Status' })).toHaveValue('s2');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Renamed title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save task' }));

    await waitFor(() => {
      expect(updateTaskMock).toHaveBeenCalledWith('ws_1', 'p1', 't1', {
        title: 'Renamed title',
        description: null,
        statusId: 's2',
      });
    });
    expect(screen.queryByText('Task detail placeholder')).not.toBeInTheDocument();
  });
});
