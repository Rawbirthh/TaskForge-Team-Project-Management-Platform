import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  archiveProject,
  createProject,
  getProject,
  listProjects,
  restoreProject,
  updateProject,
} from '@/features/projects/project-api';
import {
  archiveTask as archiveTaskApi,
  createTask as createTaskApi,
  getTask as getTaskApi,
  restoreTask as restoreTaskApi,
  updateTask as updateTaskApi,
} from '@/features/projects/task-api';
import { apiRequest } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({
  apiRequest: vi.fn(),
}));

const apiRequestMock = vi.mocked(apiRequest);

describe('project API', () => {
  afterEach(() => {
    apiRequestMock.mockReset();
  });

  it('lists projects with bounded, allowlisted query params', async () => {
    apiRequestMock.mockResolvedValue({ items: [], page: 2, limit: 5, total: 0 });

    const result = await listProjects('ws_1', {
      page: 2,
      limit: 5,
      status: 'ACTIVE',
      visibility: 'PRIVATE',
      q: 'alpha',
    });

    expect(result).toEqual({ items: [], page: 2, limit: 5, total: 0 });
    expect(apiRequestMock).toHaveBeenCalledWith(
      '/workspaces/ws_1/projects?page=2&limit=5&status=ACTIVE&visibility=PRIVATE&q=alpha',
    );
  });

  it('omits query params when no filters are provided', async () => {
    apiRequestMock.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });

    await listProjects('ws_1');

    expect(apiRequestMock).toHaveBeenCalledWith('/workspaces/ws_1/projects');
  });

  it('creates a project with POST', async () => {
    apiRequestMock.mockResolvedValue({ project: { id: 'p1' } });

    const input = {
      key: 'ALPHA',
      name: 'Alpha',
      visibility: 'WORKSPACE' as const,
      status: 'ACTIVE' as const,
    };
    await createProject('ws_1', input);

    expect(apiRequestMock).toHaveBeenCalledWith('/workspaces/ws_1/projects', {
      method: 'POST',
      body: input,
    });
  });

  it('gets, updates, archives, and restores a project', async () => {
    apiRequestMock.mockResolvedValue({ project: { id: 'p1' } });

    await getProject('ws_1', 'p1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1');

    await updateProject('ws_1', 'p1', { name: 'Renamed' });
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1', {
      method: 'PATCH',
      body: { name: 'Renamed' },
    });

    await archiveProject('ws_1', 'p1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/archive', {
      method: 'POST',
    });

    await restoreProject('ws_1', 'p1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/restore', {
      method: 'POST',
    });
  });
});

describe('task API', () => {
  afterEach(() => {
    apiRequestMock.mockReset();
  });

  it('reads a task from its workspace and project scope', async () => {
    apiRequestMock.mockResolvedValue({ task: { id: 't1' } });

    await getTaskApi('ws_1', 'p1', 't1');

    expect(apiRequestMock).toHaveBeenCalledWith('/workspaces/ws_1/projects/p1/tasks/t1');
  });

  it('creates, updates, archives, and restores a task', async () => {
    apiRequestMock.mockResolvedValue({ task: { id: 't1' } });

    const input = { title: 'Draft spec', description: 'Notes', statusId: 's1' };
    await createTaskApi('ws_1', 'p1', input);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/tasks', {
      method: 'POST',
      body: input,
    });

    await updateTaskApi('ws_1', 'p1', 't1', { title: 'Renamed' });
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/tasks/t1', {
      method: 'PATCH',
      body: { title: 'Renamed' },
    });

    await archiveTaskApi('ws_1', 'p1', 't1');
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/workspaces/ws_1/projects/p1/tasks/t1/archive',
      { method: 'POST' },
    );

    await restoreTaskApi('ws_1', 'p1', 't1');
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/workspaces/ws_1/projects/p1/tasks/t1/restore',
      { method: 'POST' },
    );
  });
});
