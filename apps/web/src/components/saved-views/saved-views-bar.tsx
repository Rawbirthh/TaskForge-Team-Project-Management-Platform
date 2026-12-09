import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiRequest } from '@/lib/api-client';
import {
  createSavedView,
  deleteSavedView,
  duplicateSavedView,
  listSavedViews,
  reorderSavedViews,
  updateSavedView,
} from '@/features/saved-views/saved-view-api';
import { savedViewsQueryKey } from '@/features/saved-views/saved-view-query';
import type {
  CreateSavedViewInput,
  SavedView,
  SavedViewConfig,
  SavedViewSurface,
  TaskListSavedConfig,
  WorkspaceSearchSavedConfig,
} from '@/types/saved-view';

type Props = {
  workspaceId: string | undefined;
  surface: SavedViewSurface;
  currentConfig: SavedViewConfig;
  onApply: (view: SavedView) => void;
  canSave: boolean;
};

export function SavedViewsBar({ workspaceId, surface, currentConfig, onApply, canSave }: Props) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: savedViewsQueryKey(workspaceId, surface),
    queryFn: () => listSavedViews(workspaceId!, surface),
    enabled: Boolean(workspaceId),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const nameValue = name.trim();
      if (surface === 'TASK_LIST') {
        const config = currentConfig as TaskListSavedConfig;
        const input: CreateSavedViewInput = { name: nameValue, surface: 'TASK_LIST', config };
        return createSavedView(workspaceId!, input);
      }
      const config = currentConfig as WorkspaceSearchSavedConfig;
      const input: CreateSavedViewInput = { name: nameValue, surface: 'WORKSPACE_SEARCH', config };
      return createSavedView(workspaceId!, input);
    },
    onSuccess: async (saved) => {
      setName('');
      setError(null);
      setSelectedId(saved.id);
      await queryClient.invalidateQueries({ queryKey: savedViewsQueryKey(workspaceId, surface) });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not save view'),
  });

  const deleteMutation = useMutation({
    mutationFn: (viewId: string) => deleteSavedView(workspaceId!, viewId),
    onSuccess: async () => {
      setSelectedId('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: savedViewsQueryKey(workspaceId, surface) });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not delete view'),
  });

  const renameMutation = useMutation({
    mutationFn: ({ viewId, nextName }: { viewId: string; nextName: string }) =>
      updateSavedView(workspaceId!, viewId, { name: nextName }),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: savedViewsQueryKey(workspaceId, surface) });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not rename view'),
  });
  const duplicateMutation = useMutation({
    mutationFn: (viewId: string) => duplicateSavedView(workspaceId!, viewId),
    onSuccess: async (saved) => {
      setSelectedId(saved.id);
      setError(null);
      await queryClient.invalidateQueries({ queryKey: savedViewsQueryKey(workspaceId, surface) });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not duplicate view'),
  });
  const reorderMutation = useMutation({
    mutationFn: (orderedViewIds: string[]) =>
      reorderSavedViews(workspaceId!, surface, orderedViewIds),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: savedViewsQueryKey(workspaceId, surface) });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not reorder views'),
  });

  const views = useMemo(() => query.data?.items ?? [], [query.data]);
  const selected = useMemo(() => views.find((v) => v.id === selectedId), [views, selectedId]);

  if (!workspaceId) return null;

  return (
    <div className="bg-panel/40 space-y-2 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1">
          <label
            className="mb-1 block text-sm font-medium text-ink"
            htmlFor={`saved-view-${surface}`}
          >
            Saved view
          </label>
          <select
            id={`saved-view-${surface}`}
            className="h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">Select a saved view…</option>
            {views.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!selected || query.isLoading}
          onClick={() => {
            const view = views.find((v) => v.id === selectedId);
            if (!view) return;
            void (async () => {
              try {
                const res = await apiRequest<{ savedView: SavedView }>(
                  `/workspaces/${workspaceId}/saved-views/${view.id}`,
                );
                onApply(res.savedView);
                setError(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not apply saved view');
              }
            })();
          }}
        >
          Apply
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!selected || renameMutation.isPending}
          onClick={() => {
            if (!selected) return;
            const nextName = window.prompt('Rename saved view', selected.name);
            if (!nextName || !nextName.trim() || nextName.trim() === selected.name) return;
            renameMutation.mutate({ viewId: selected.id, nextName: nextName.trim() });
          }}
        >
          Rename
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!selected || duplicateMutation.isPending}
          onClick={() => selected && duplicateMutation.mutate(selected.id)}
        >
          Duplicate
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!selected || reorderMutation.isPending}
          onClick={() => {
            if (!selected) return;
            const idx = views.findIndex((v) => v.id === selected.id);
            if (idx <= 0) return;
            const ids = views.map((v) => v.id);
            const a = ids[idx - 1];
            const b = ids[idx];
            if (!a || !b) return;
            ids[idx - 1] = b;
            ids[idx] = a;
            reorderMutation.mutate(ids);
          }}
        >
          Move up
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!selected || reorderMutation.isPending}
          onClick={() => {
            if (!selected) return;
            const idx = views.findIndex((v) => v.id === selected.id);
            if (idx < 0 || idx >= views.length - 1) return;
            const ids = views.map((v) => v.id);
            const a = ids[idx];
            const b = ids[idx + 1];
            if (!a || !b) return;
            ids[idx] = b;
            ids[idx + 1] = a;
            reorderMutation.mutate(ids);
          }}
        >
          Move down
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!selected || deleteMutation.isPending}
          onClick={() =>
            selected &&
            window.confirm(`Delete saved view "${selected.name}"?`) &&
            deleteMutation.mutate(selected.id)
          }
        >
          Delete
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1">
          <label
            className="mb-1 block text-sm font-medium text-ink"
            htmlFor={`save-view-name-${surface}`}
          >
            Save current view
          </label>
          <Input
            id={`save-view-name-${surface}`}
            value={name}
            maxLength={60}
            placeholder="View name"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button
          type="button"
          size="sm"
          disabled={!canSave || !name.trim() || saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
        >
          {saveMutation.isPending ? 'Saving…' : 'Save view'}
        </Button>
      </div>

      {query.isLoading ? <p className="text-xs text-muted">Loading saved views…</p> : null}
      {query.isError ? <p className="text-xs text-danger">Could not load saved views.</p> : null}
      {!query.isLoading && !query.isError && views.length === 0 ? (
        <p className="text-xs text-muted">No saved views yet.</p>
      ) : null}
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
