import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createProjectLabel,
  deleteProjectLabel,
  listProjectLabels,
  updateProjectLabel,
} from '@/features/projects/project-label-api';
import { apiRequest } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({
  apiRequest: vi.fn(),
}));

const apiRequestMock = vi.mocked(apiRequest);

describe('project label API', () => {
  afterEach(() => {
    apiRequestMock.mockReset();
  });

  it('lists labels with bounded pagination and an encoded search term', async () => {
    apiRequestMock.mockResolvedValue({ items: [], page: 2, limit: 20, total: 0 });

    await listProjectLabels('ws_1', 'p1', { page: 2, limit: 20, q: '  triage  ' });

    expect(apiRequestMock).toHaveBeenCalledWith(
      '/workspaces/ws_1/projects/p1/labels?page=2&limit=20&q=triage',
    );
  });

  it('sends default page and limit for an unfiltered list', async () => {
    apiRequestMock.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });

    await listProjectLabels('ws_1', 'p1');

    expect(apiRequestMock).toHaveBeenCalledWith(
      '/workspaces/ws_1/projects/p1/labels?page=1&limit=20',
    );
  });

  it('creates, updates, and deletes labels with the documented methods', async () => {
    apiRequestMock.mockResolvedValue(undefined);

    await createProjectLabel('ws_1', 'p1', { name: 'Bug', color: null });
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/labels', {
      method: 'POST',
      body: { name: 'Bug', color: null },
    });

    await updateProjectLabel('ws_1', 'p1', 'l1', { name: 'Defect' });
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/labels/l1', {
      method: 'PATCH',
      body: { name: 'Defect' },
    });

    await deleteProjectLabel('ws_1', 'p1', 'l1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/workspaces/ws_1/projects/p1/labels/l1', {
      method: 'DELETE',
    });
  });
});
