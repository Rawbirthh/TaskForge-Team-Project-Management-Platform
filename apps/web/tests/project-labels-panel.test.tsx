import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectLabelsPanel } from '@/components/projects/project-labels-panel';
import {
  createProjectLabel,
  deleteProjectLabel,
  listProjectLabels,
  updateProjectLabel,
} from '@/features/projects/project-label-api';
import { ApiError } from '@/lib/api-client';
import type { ProjectLabel, ProjectLabelListResponse } from '@/types/project-label';

vi.mock('@/features/projects/project-label-api', () => ({
  listProjectLabels: vi.fn(),
  createProjectLabel: vi.fn(),
  updateProjectLabel: vi.fn(),
  deleteProjectLabel: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const listProjectLabelsMock = vi.mocked(listProjectLabels);
const createProjectLabelMock = vi.mocked(createProjectLabel);
const updateProjectLabelMock = vi.mocked(updateProjectLabel);
const deleteProjectLabelMock = vi.mocked(deleteProjectLabel);

function label(id: string, name: string, color: string | null = null): ProjectLabel {
  return {
    id,
    projectId: 'p1',
    name,
    color,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function response(items: ProjectLabel[], total = items.length): ProjectLabelListResponse {
  return { items, page: 1, limit: 20, total };
}

function renderPanel(canManage = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ProjectLabelsPanel
        workspaceId="ws_1"
        projectId="p1"
        canManage={canManage}
        isArchived={false}
      />
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

beforeEach(() => {
  listProjectLabelsMock.mockResolvedValue(response([]));
  createProjectLabelMock.mockResolvedValue({ label: label('l1', 'Bug', '#2563eb') });
  updateProjectLabelMock.mockResolvedValue({ label: label('l1', 'Defect', '#dc2626') });
  deleteProjectLabelMock.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('project labels panel', () => {
  it('is manager-only', async () => {
    renderPanel(false);

    expect(
      await screen.findByText('You do not have permission to manage labels.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add label' })).not.toBeInTheDocument();
    expect(listProjectLabelsMock).not.toHaveBeenCalled();
  });

  it('shows loading and error-with-retry states', async () => {
    let resolveList: ((value: ProjectLabelListResponse) => void) | undefined;
    listProjectLabelsMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveList = resolve;
      }),
    );
    renderPanel();

    expect(await screen.findByText('Loading labels…')).toBeInTheDocument();
    resolveList?.(response([]));
    expect(await screen.findByText('No labels yet')).toBeInTheDocument();

    listProjectLabelsMock.mockRejectedValueOnce(new ApiError(500, 'UNKNOWN_ERROR', 'Server error'));
    fireEvent.change(screen.getByLabelText('Search labels'), { target: { value: 'bug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Could not load labels')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(listProjectLabelsMock).toHaveBeenCalledTimes(3));
  });

  it('creates a label and invalidates label and task caches', async () => {
    const { queryClient } = renderPanel();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByText('No labels yet');

    fireEvent.click(screen.getByRole('button', { name: 'Add label' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Bug' } });
    fireEvent.change(screen.getByLabelText('Color'), { target: { value: '#2563eb' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(createProjectLabelMock).toHaveBeenCalledWith('ws_1', 'p1', {
        name: 'Bug',
        color: '#2563eb',
      });
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['project-labels', 'ws_1', 'p1'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['task', 'ws_1', 'p1'] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['project-overview', 'ws_1', 'p1'],
    });
  });

  it('renames and recolors an existing label', async () => {
    listProjectLabelsMock.mockResolvedValue(response([label('l1', 'Bug', '#2563eb')]));
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Defect' } });
    fireEvent.change(screen.getByLabelText('Color'), { target: { value: '#dc2626' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateProjectLabelMock).toHaveBeenCalledWith('ws_1', 'p1', 'l1', {
        name: 'Defect',
        color: '#dc2626',
      });
    });
  });

  it('deletes a label after confirmation', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    listProjectLabelsMock.mockResolvedValue(response([label('l1', 'Bug')]));
    const { queryClient } = renderPanel();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteProjectLabelMock).toHaveBeenCalledWith('ws_1', 'p1', 'l1'));
    expect(confirmSpy).toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['task', 'ws_1', 'p1'] });
  });

  it('shows field-level errors from the API', async () => {
    createProjectLabelMock.mockRejectedValueOnce(
      new ApiError(409, 'LABEL_NAME_TAKEN', 'Request validation failed', {
        details: [{ path: 'name', message: 'A label with this name already exists' }],
      }),
    );
    renderPanel();
    await screen.findByText('No labels yet');

    fireEvent.click(screen.getByRole('button', { name: 'Add label' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Bug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(
      (await screen.findAllByText('A label with this name already exists')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
  });
});
