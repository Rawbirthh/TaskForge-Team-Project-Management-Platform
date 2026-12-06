import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  createWorkflowStatus,
  deleteWorkflowStatus,
  listWorkflowStatuses,
  reorderWorkflowStatuses,
  updateWorkflowStatus,
} from '@/features/projects/workflow-status-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorState, LoadingState } from '@/components/ui/page-state';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import type {
  CreateWorkflowStatusInput,
  UpdateWorkflowStatusInput,
  WorkflowStatus,
  WorkflowStatusCategory,
} from '@/types/project';

interface WorkflowStatusesPanelProps {
  workspaceId: string;
  projectId: string;
  canManage: boolean;
  isArchived: boolean;
}

const CATEGORIES: WorkflowStatusCategory[] = ['TODO', 'IN_PROGRESS', 'DONE'];

export function WorkflowStatusesPanel({
  workspaceId,
  projectId,
  canManage,
  isArchived,
}: WorkflowStatusesPanelProps) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<WorkflowStatus | null>(null);
  const [form, setForm] = useState<CreateWorkflowStatusInput>({
    key: '',
    name: '',
    category: 'TODO',
    color: '',
  });
  const [editIsActive, setEditIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const queryKey = ['workflow-statuses', workspaceId, projectId];
  const statusesQuery = useQuery({
    queryKey,
    queryFn: () => listWorkflowStatuses(workspaceId, projectId),
  });

  const createMutation = useMutation({
    mutationFn: (input: CreateWorkflowStatusInput) =>
      createWorkflowStatus(workspaceId, projectId, input),
    onSuccess: async () => {
      setDialogOpen(false);
      setFormError(null);
      resetForm();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
      ]);
      toast.success('Workflow status created.');
    },
    onError: (error: unknown) => {
      setFormError(getProjectErrorMessage(error, 'Failed to create status.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateWorkflowStatusInput }) =>
      updateWorkflowStatus(workspaceId, projectId, id, input),
    onSuccess: async () => {
      setDialogOpen(false);
      setEditing(null);
      setFormError(null);
      resetForm();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
      ]);
      toast.success('Workflow status updated.');
    },
    onError: (error: unknown) => {
      setFormError(getProjectErrorMessage(error, 'Failed to update status.'));
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (statusIds: string[]) =>
      reorderWorkflowStatuses(workspaceId, projectId, { statusIds }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
      ]);
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to reorder statuses.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteWorkflowStatus(workspaceId, projectId, id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
      ]);
      toast.success('Workflow status deleted.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to delete status.'));
    },
  });

  function resetForm() {
    setForm({ key: '', name: '', category: 'TODO', color: '' });
    setEditIsActive(true);
  }

  function openCreate() {
    setEditing(null);
    resetForm();
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(status: WorkflowStatus) {
    setEditing(status);
    setForm({
      key: status.key,
      name: status.name,
      category: status.category,
      color: status.color ?? '',
    });
    setEditIsActive(status.isActive);
    setFormError(null);
    setDialogOpen(true);
  }

  function submitForm() {
    const input: CreateWorkflowStatusInput = {
      key: form.key.trim().toUpperCase(),
      name: form.name.trim(),
      category: form.category,
      color: form.color?.trim() ? form.color.trim() : null,
    };
    if (editing) {
      const updateInput: UpdateWorkflowStatusInput = {
        name: input.name,
        category: input.category,
        color: form.color?.trim() ? form.color.trim() : null,
        isActive: editIsActive,
      };
      updateMutation.mutate({ id: editing.id, input: updateInput });
    } else {
      createMutation.mutate(input);
    }
  }

  function move(index: number, direction: -1 | 1) {
    if (!statusesQuery.data) return;
    const items = [...statusesQuery.data.items];
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target]!, items[index]!];
    reorderMutation.mutate(items.map((s) => s.id));
  }

  if (statusesQuery.isLoading) {
    return <LoadingState label="Loading workflow statuses…" />;
  }
  if (statusesQuery.isError || !statusesQuery.data) {
    return (
      <ErrorState
        title="Could not load workflow statuses"
        description="Try again."
        onRetry={() => void statusesQuery.refetch()}
      />
    );
  }

  const items = statusesQuery.data.items;
  const activeItems = items.filter((s) => s.isActive);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Workflow statuses</CardTitle>
        {canManage && !isArchived ? (
          <Button size="sm" onClick={openCreate}>
            Add status
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {isArchived ? (
          <p className="text-sm text-muted">This project is archived; workflow is read-only.</p>
        ) : null}

        {/* Board preview */}
        <div className="flex flex-wrap gap-2">
          {activeItems.map((s) => (
            <span
              key={s.id}
              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs"
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: s.color ?? '#94a3b8' }}
                aria-hidden="true"
              />
              {s.name}
            </span>
          ))}
        </div>

        {items.length === 0 ? (
          <p className="text-sm text-muted">No workflow statuses yet.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((status, index) => (
              <li
                key={status.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line p-2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 rounded-full"
                    style={{ backgroundColor: status.color ?? '#94a3b8' }}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-ink">{status.name}</span>
                  <span className="text-xs text-muted">{status.key}</span>
                  <span className="rounded bg-surface px-1.5 py-0.5 text-xs text-muted">
                    {status.category}
                  </span>
                  {!status.isActive ? <span className="text-xs text-muted">(inactive)</span> : null}
                </div>
                {canManage && !isArchived ? (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={index === 0 || reorderMutation.isPending}
                      onClick={() => move(index, -1)}
                      aria-label={`Move ${status.name} up`}
                    >
                      ↑
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={index === items.length - 1 || reorderMutation.isPending}
                      onClick={() => move(index, 1)}
                      aria-label={`Move ${status.name} down`}
                    >
                      ↓
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => openEdit(status)}>
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Delete status "${status.name}"?`)) {
                          deleteMutation.mutate(status.id);
                        }
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editing ? 'Edit workflow status' : 'Add workflow status'}</DialogTitle>
              <DialogDescription>
                {editing
                  ? 'Update the status name, category, color, or active state. Key is immutable.'
                  : 'Create a new workflow status for this project.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              {!editing ? (
                <div>
                  <label className="block text-sm font-medium text-ink" htmlFor="ws-key">
                    Key
                  </label>
                  <input
                    id="ws-key"
                    className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
                    value={form.key}
                    onChange={(e) => setForm((f) => ({ ...f, key: e.target.value }))}
                    placeholder="e.g. BLOCKED"
                  />
                </div>
              ) : null}
              <div>
                <label className="block text-sm font-medium text-ink" htmlFor="ws-name">
                  Name
                </label>
                <input
                  id="ws-name"
                  className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink" htmlFor="ws-category">
                  Category
                </label>
                <select
                  id="ws-category"
                  className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
                  value={form.category}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, category: e.target.value as WorkflowStatusCategory }))
                  }
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink" htmlFor="ws-color">
                  Color
                </label>
                <input
                  id="ws-color"
                  className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
                  value={form.color ?? ''}
                  onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                  placeholder="#3b82f6"
                />
              </div>
              {editing ? (
                <div className="flex items-center gap-2">
                  <input
                    id="ws-active"
                    type="checkbox"
                    checked={editIsActive}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                  />
                  <label htmlFor="ws-active" className="text-sm text-ink">
                    Active
                  </label>
                </div>
              ) : null}
              {formError ? <p className="text-sm text-danger">{formError}</p> : null}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={submitForm}
                disabled={
                  createMutation.isPending ||
                  updateMutation.isPending ||
                  (!editing && (!form.key.trim() || !form.name.trim()))
                }
              >
                {editing ? 'Save' : 'Create'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
