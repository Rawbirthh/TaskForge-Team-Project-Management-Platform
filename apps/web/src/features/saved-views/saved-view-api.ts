import { apiRequest } from '@/lib/api-client';
import type {
  CreateSavedViewInput,
  SavedView,
  SavedViewListResponse,
  SavedViewSurface,
  UpdateSavedViewInput,
} from '@/types/saved-view';

export function listSavedViews(
  workspaceId: string,
  surface: SavedViewSurface,
): Promise<SavedViewListResponse> {
  const params = new URLSearchParams({ surface, limit: '50' });
  return apiRequest<SavedViewListResponse>(
    `/workspaces/${workspaceId}/saved-views?${params.toString()}`,
  );
}

export async function createSavedView(
  workspaceId: string,
  input: CreateSavedViewInput,
): Promise<SavedView> {
  const res = await apiRequest<{ savedView: SavedView }>(`/workspaces/${workspaceId}/saved-views`, {
    method: 'POST',
    body: input,
  });
  return res.savedView;
}

export async function updateSavedView(
  workspaceId: string,
  viewId: string,
  input: UpdateSavedViewInput,
): Promise<SavedView> {
  const res = await apiRequest<{ savedView: SavedView }>(
    `/workspaces/${workspaceId}/saved-views/${viewId}`,
    {
      method: 'PATCH',
      body: input,
    },
  );
  return res.savedView;
}

export async function duplicateSavedView(workspaceId: string, viewId: string): Promise<SavedView> {
  const res = await apiRequest<{ savedView: SavedView }>(
    `/workspaces/${workspaceId}/saved-views/${viewId}/duplicate`,
    {
      method: 'POST',
    },
  );
  return res.savedView;
}

export async function deleteSavedView(workspaceId: string, viewId: string): Promise<void> {
  await apiRequest<{ deleted: boolean; viewId: string }>(
    `/workspaces/${workspaceId}/saved-views/${viewId}`,
    {
      method: 'DELETE',
    },
  );
}

export async function reorderSavedViews(
  workspaceId: string,
  surface: SavedViewSurface,
  orderedViewIds: string[],
): Promise<SavedViewListResponse> {
  return apiRequest<SavedViewListResponse>(`/workspaces/${workspaceId}/saved-views/reorder`, {
    method: 'POST',
    body: { surface, orderedViewIds },
  });
}
