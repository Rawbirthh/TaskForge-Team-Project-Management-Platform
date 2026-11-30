import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  createProjectLabel,
  deleteProjectLabel,
  listProjectLabels,
  updateProjectLabel,
} from '@/features/projects/project-label-api';
import {
  getProjectErrorMessage,
  getProjectFieldErrors,
} from '@/features/projects/project-form-utils';
import { invalidateTaskData } from '@/components/tasks/task-utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import type {
  CreateProjectLabelInput,
  ProjectLabel,
  UpdateProjectLabelInput,
} from '@/types/project-label';

const PAGE_SIZE = 20;
const NAME_MAX = 40;
const COLOR_MAX = 32;

interface ProjectLabelsPanelProps {
  workspaceId: string;
  projectId: string;
  canManage: boolean;
  isArchived: boolean;
}

export function ProjectLabelsPanel({
  workspaceId,
  projectId,
  canManage,
  isArchived,
}: ProjectLabelsPanelProps) {
  const queryClient = useQueryClient();
  const formId = useId();
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectLabel | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const queryKey = ['project-labels', workspaceId, projectId];
  const labelsQuery = useQuery({
    queryKey: [...queryKey, { page, q: search }],
    queryFn: () =>
      listProjectLabels(workspaceId, projectId, {
        page,
        limit: PAGE_SIZE,
        q: search || undefined,
      }),
    enabled: canManage,
  });

  async function refreshAfterMutation() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      invalidateTaskData(queryClient, workspaceId, projectId),
    ]);
  }

  function handleMutationError(error: unknown) {
    const message = getProjectErrorMessage(error, 'Failed to save label.');
    setFormError(message);
    setFieldErrors(getProjectFieldErrors(error));
    toast.error(message);
  }

  const createMutation = useMutation({
    mutationFn: (input: CreateProjectLabelInput) =>
      createProjectLabel(workspaceId, projectId, input),
    onSuccess: async () => {
      setDialogOpen(false);
      resetForm();
      await refreshAfterMutation();
      toast.success('Label created.');
    },
    onError: handleMutationError,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProjectLabelInput }) =>
      updateProjectLabel(workspaceId, projectId, id, input),
    onSuccess: async () => {
      setDialogOpen(false);
      resetForm();
      await refreshAfterMutation();
      toast.success('Label updated.');
    },
    onError: handleMutationError,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteProjectLabel(workspaceId, projectId, id),
    onSuccess: async () => {
      await refreshAfterMutation();
      toast.success('Label deleted.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to delete label.'));
    },
  });

  const isPending =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  function resetForm() {
    setEditing(null);
    setName('');
    setColor('');
    setFieldErrors({});
    setFormError(null);
  }

  function openCreate() {
    resetForm();
    setDialogOpen(true);
  }

  function openEdit(label: ProjectLabel) {
    setEditing(label);
    setName(label.name);
    setColor(label.color ?? '');
    setFieldErrors({});
    setFormError(null);
    setDialogOpen(true);
  }

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedColor = color.trim();
    const errors: Record<string, string> = {};
    if (!trimmedName) errors.name = 'Name is required.';
    else if (trimmedName.length > NAME_MAX)
      errors.name = `Name must be at most ${NAME_MAX} characters.`;
    if (trimmedColor.length > COLOR_MAX)
      errors.color = `Color must be at most ${COLOR_MAX} characters.`;
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    if (editing) {
      const input: UpdateProjectLabelInput = {
        name: trimmedName,
        color: trimmedColor || null,
      };
      updateMutation.mutate({ id: editing.id, input });
    } else {
      const input: CreateProjectLabelInput = {
        name: trimmedName,
        color: trimmedColor || null,
      };
      createMutation.mutate(input);
    }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchDraft.trim());
    setPage(1);
  }

  if (!canManage) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Labels</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="note" className="text-sm text-muted">
            You do not have permission to manage labels.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (labelsQuery.isLoading) {
    return <LoadingState label="Loading labels…" />;
  }
  if (labelsQuery.isError || !labelsQuery.data) {
    return (
      <ErrorState
        title="Could not load labels"
        description="Try again."
        onRetry={() => void labelsQuery.refetch()}
      />
    );
  }

  const { items, page: currentPage, total } = labelsQuery.data;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Labels</CardTitle>
        {!isArchived ? (
          <Button size="sm" onClick={openCreate}>
            Add label
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {isArchived ? (
          <p className="text-sm text-muted">This project is archived; labels are read-only.</p>
        ) : null}

        <form onSubmit={submitSearch} className="flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1 space-y-1.5">
            <label htmlFor={`${formId}-search`} className="block text-sm font-medium text-ink">
              Search labels
            </label>
            <Input
              id={`${formId}-search`}
              value={searchDraft}
              maxLength={100}
              placeholder="Filter by name"
              onChange={(event) => setSearchDraft(event.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" size="sm">
            Search
          </Button>
        </form>

        {items.length === 0 ? (
          <EmptyState
            title="No labels yet"
            description={
              search
                ? 'No labels match your search. Try a different name.'
                : 'Create a label to categorize tasks in this project.'
            }
          />
        ) : (
          <ul className="space-y-2">
            {items.map((label) => (
              <li
                key={label.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line p-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">
                    <span
                      className="inline-block size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: label.color ?? '#94a3b8' }}
                      aria-hidden="true"
                    />
                    {label.name}
                  </Badge>
                  <span className="text-xs text-muted">{label.color ?? 'No color'}</span>
                </div>
                {!isArchived ? (
                  <div className="flex gap-1">
                    <Button variant="secondary" size="sm" onClick={() => openEdit(label)}>
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={isPending}
                      onClick={() => {
                        if (window.confirm(`Delete label "${label.name}"?`)) {
                          deleteMutation.mutate(label.id);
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

        {total > PAGE_SIZE ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>
              Page {currentPage} of {pageCount} · {total} labels
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage <= 1 || isPending}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage >= pageCount || isPending}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editing ? 'Edit label' : 'Add label'}</DialogTitle>
              <DialogDescription>
                {editing
                  ? 'Rename the label or change its color.'
                  : 'Create a label for tasks in this project.'}
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={submitForm}
              className="space-y-3"
              aria-describedby={formError ? `${formId}-form-error` : undefined}
            >
              <div className="space-y-1.5">
                <label htmlFor={`${formId}-name`} className="block text-sm font-medium text-ink">
                  Name
                </label>
                <Input
                  id={`${formId}-name`}
                  value={name}
                  maxLength={NAME_MAX}
                  required
                  aria-invalid={fieldErrors.name ? true : undefined}
                  aria-describedby={fieldErrors.name ? `${formId}-name-error` : undefined}
                  onChange={(event) => setName(event.target.value)}
                />
                {fieldErrors.name ? (
                  <p id={`${formId}-name-error`} role="alert" className="text-sm text-red-600">
                    {fieldErrors.name}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${formId}-color`} className="block text-sm font-medium text-ink">
                  Color
                </label>
                <Input
                  id={`${formId}-color`}
                  value={color}
                  maxLength={COLOR_MAX}
                  placeholder="#3b82f6"
                  aria-invalid={fieldErrors.color ? true : undefined}
                  aria-describedby={fieldErrors.color ? `${formId}-color-error` : undefined}
                  onChange={(event) => setColor(event.target.value)}
                />
                <p className="text-xs text-muted">Optional. Use a hex value or a color name.</p>
                {fieldErrors.color ? (
                  <p id={`${formId}-color-error`} role="alert" className="text-sm text-red-600">
                    {fieldErrors.color}
                  </p>
                ) : null}
              </div>
              {formError ? (
                <p id={`${formId}-form-error`} role="alert" className="text-sm text-red-600">
                  {formError}
                </p>
              ) : null}
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" isLoading={isPending} disabled={!name.trim() || isPending}>
                  {editing ? 'Save' : 'Create'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
