import { useEffect, useMemo, useState } from 'react';
import type React from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  archiveMilestone,
  completeMilestone,
  createMilestone,
  listMilestones,
  reopenMilestone,
  updateMilestone,
} from '@/features/projects/milestone-api';
import { listTasks } from '@/features/projects/task-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import type { Milestone, MilestoneStatus } from '@/types/milestone';
import type { TaskListItem } from '@/types/task';

interface Props {
  workspaceId: string;
  projectId: string;
  canManage: boolean;
  isArchivedProject: boolean;
}

interface FormState {
  name: string;
  description: string;
  targetDate: string;
}

type StatusFilter = 'ALL' | MilestoneStatus;

const emptyForm: FormState = { name: '', description: '', targetDate: '' };
const PAGE_SIZE = 5;
const TASKS_PAGE_SIZE = 20;

function statusVariant(status: MilestoneStatus): 'neutral' | 'success' | 'warning' {
  if (status === 'COMPLETED') return 'success';
  if (status === 'ARCHIVED') return 'warning';
  return 'neutral';
}

function taskStatusLabel(item: TaskListItem): string {
  return item.status.name;
}

export function ProjectMilestonesPanel({
  workspaceId,
  projectId,
  canManage,
  isArchivedProject,
}: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(emptyForm);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [nameFilter, setNameFilter] = useState('');
  const [nameFilterInput, setNameFilterInput] = useState('');
  const [tasksMilestone, setTasksMilestone] = useState<Milestone | null>(null);
  const [tasksPage, setTasksPage] = useState(1);
  const [loadedTasks, setLoadedTasks] = useState<TaskListItem[]>([]);

  const query = useQuery({
    queryKey: [
      'project-milestones',
      workspaceId,
      projectId,
      { page, limit: PAGE_SIZE, status: statusFilter, q: nameFilter },
    ],
    queryFn: () =>
      listMilestones(workspaceId, projectId, {
        page,
        limit: PAGE_SIZE,
        status: statusFilter,
        ...(nameFilter ? { q: nameFilter } : {}),
      }),
    enabled: Boolean(workspaceId && projectId),
  });

  const tasksQuery = useQuery({
    queryKey: ['milestone-tasks', workspaceId, projectId, tasksMilestone?.id, tasksPage],
    queryFn: () =>
      listTasks(workspaceId, projectId, {
        milestoneId: tasksMilestone!.id,
        page: tasksPage,
        limit: TASKS_PAGE_SIZE,
        archived: 'ALL',
        sort: 'updatedAt',
        direction: 'desc',
      }),
    enabled: Boolean(workspaceId && projectId && tasksMilestone?.id),
  });

  // Append newly fetched page when modal is open.
  useEffect(() => {
    if (!tasksQuery.data || !tasksMilestone) return;
    if (tasksPage === 1) {
      setLoadedTasks(tasksQuery.data.items);
      return;
    }
    setLoadedTasks((prev) => {
      const seen = new Set(prev.map((t) => t.id));
      const next = tasksQuery.data.items.filter((t) => !seen.has(t.id));
      return next.length ? [...prev, ...next] : prev;
    });
  }, [tasksQuery.data, tasksMilestone, tasksPage]);

  async function invalidate() {
    await queryClient.invalidateQueries({
      queryKey: ['project-milestones', workspaceId, projectId],
    });
  }

  const createMutation = useMutation({
    mutationFn: () =>
      createMilestone(workspaceId, projectId, {
        name: form.name.trim(),
        description: form.description.trim() ? form.description.trim() : null,
        targetDate: form.targetDate || null,
      }),
    onSuccess: async () => {
      setForm(emptyForm);
      setPage(1);
      await invalidate();
      toast.success('Milestone created.');
    },
    onError: (error) => toast.error(getProjectErrorMessage(error, 'Failed to create milestone.')),
  });

  const updateMutation = useMutation({
    mutationFn: (milestoneId: string) =>
      updateMilestone(workspaceId, projectId, milestoneId, {
        name: editForm.name.trim(),
        description: editForm.description.trim() ? editForm.description.trim() : null,
        targetDate: editForm.targetDate || null,
      }),
    onSuccess: async () => {
      setEditingId(null);
      await invalidate();
      toast.success('Milestone updated.');
    },
    onError: (error) => toast.error(getProjectErrorMessage(error, 'Failed to update milestone.')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({
      id,
      action,
    }: {
      id: string;
      action: 'complete' | 'archive' | 'reopen';
    }) => {
      if (action === 'complete') return completeMilestone(workspaceId, projectId, id);
      if (action === 'archive') return archiveMilestone(workspaceId, projectId, id);
      return reopenMilestone(workspaceId, projectId, id);
    },
    onSuccess: async () => {
      await invalidate();
    },
    onError: (error) => toast.error(getProjectErrorMessage(error, 'Failed to update milestone.')),
  });

  const milestones = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const taskTotal = tasksQuery.data?.total ?? 0;
  const canLoadMoreTasks = loadedTasks.length < taskTotal;

  function startEdit(m: Milestone) {
    setEditingId(m.id);
    setEditForm({ name: m.name, description: m.description ?? '', targetDate: m.targetDate ?? '' });
  }

  function applyNameFilter() {
    setPage(1);
    setNameFilter(nameFilterInput.trim());
  }

  function openTasksModal(m: Milestone) {
    setTasksMilestone(m);
    setTasksPage(1);
    setLoadedTasks([]);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Milestones</CardTitle>
        <p className="text-sm text-muted">
          Track release targets. Progress includes all associated tasks (including archived).
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage && !isArchivedProject ? (
          <form
            className="grid gap-3 rounded-xl border border-line/60 p-3 md:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
          >
            <div className="space-y-1 md:col-span-2">
              <label htmlFor="milestone-name" className="text-sm font-medium text-ink">
                Name
              </label>
              <Input
                id="milestone-name"
                value={form.name}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setForm((s) => ({ ...s, name: e.target.value }))
                }
                maxLength={120}
                required
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="milestone-target" className="text-sm font-medium text-ink">
                Target date
              </label>
              <Input
                id="milestone-target"
                type="date"
                value={form.targetDate}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setForm((s) => ({ ...s, targetDate: e.target.value }))
                }
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={createMutation.isPending || !form.name.trim()}>
                {createMutation.isPending ? 'Creating...' : 'Add milestone'}
              </Button>
            </div>
            <div className="space-y-1 md:col-span-4">
              <label htmlFor="milestone-desc" className="text-sm font-medium text-ink">
                Description (optional)
              </label>
              <textarea
                id="milestone-desc"
                className="min-h-20 w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink"
                value={form.description}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setForm((s) => ({ ...s, description: e.target.value }))
                }
                maxLength={2000}
                rows={2}
              />
            </div>
          </form>
        ) : null}

        <div className="grid gap-3 rounded-xl border border-line/60 p-3 md:grid-cols-4">
          <div className="space-y-1 md:col-span-2">
            <label htmlFor="milestone-filter-name" className="text-sm font-medium text-ink">
              Filter by name
            </label>
            <div className="flex gap-2">
              <Input
                id="milestone-filter-name"
                value={nameFilterInput}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setNameFilterInput(e.target.value)
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyNameFilter();
                  }
                }}
                placeholder="Milestone name"
                maxLength={120}
              />
              <Button type="button" variant="secondary" onClick={applyNameFilter}>
                Apply
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="milestone-filter-status" className="text-sm font-medium text-ink">
              Status
            </label>
            <select
              id="milestone-filter-status"
              className="h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setPage(1);
              }}
            >
              <option value="ALL">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="COMPLETED">Completed</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setNameFilterInput('');
                setNameFilter('');
                setStatusFilter('ALL');
                setPage(1);
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>

        {query.isLoading ? <LoadingState label="Loading milestones..." /> : null}
        {query.isError ? (
          <ErrorState
            title="Couldn't load milestones"
            description={getProjectErrorMessage(query.error, 'Try again.')}
            onRetry={() => void query.refetch()}
          />
        ) : null}
        {!query.isLoading && !query.isError && milestones.length === 0 ? (
          <EmptyState
            title="No milestones found"
            description="Create a milestone or adjust filters."
          />
        ) : null}

        <div className="space-y-3">
          {milestones.map((m) => {
            const editing = editingId === m.id;
            return (
              <div key={m.id} className="rounded-xl border border-line/60 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-ink">{m.name}</p>
                      <Badge variant={statusVariant(m.status)}>{m.status}</Badge>
                      {m.overdue ? <Badge variant="danger">Overdue</Badge> : null}
                    </div>
                    {m.description ? <p className="text-sm text-muted">{m.description}</p> : null}
                    <p className="text-xs text-muted">
                      Target: {m.targetDate ?? 'No target date'} · Progress:{' '}
                      {m.progress.completedTasks}/{m.progress.totalTasks} (
                      {m.progress.completionPercent}%)
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openTasksModal(m)}
                    >
                      View tasks ({m.progress.totalTasks})
                    </Button>
                    {canManage && !isArchivedProject ? (
                      <>
                        <Button variant="secondary" size="sm" onClick={() => startEdit(m)}>
                          Edit
                        </Button>
                        {m.status !== 'COMPLETED' && m.status !== 'ARCHIVED' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionMutation.isPending}
                            onClick={() => actionMutation.mutate({ id: m.id, action: 'complete' })}
                          >
                            Complete
                          </Button>
                        ) : null}
                        {m.status !== 'ARCHIVED' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionMutation.isPending}
                            onClick={() => actionMutation.mutate({ id: m.id, action: 'archive' })}
                          >
                            Archive
                          </Button>
                        ) : null}
                        {m.status !== 'OPEN' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionMutation.isPending}
                            onClick={() => actionMutation.mutate({ id: m.id, action: 'reopen' })}
                          >
                            Reopen
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>

                {editing ? (
                  <form
                    className="mt-3 grid gap-3 border-t border-line/60 pt-3 md:grid-cols-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      updateMutation.mutate(m.id);
                    }}
                  >
                    <div className="space-y-1 md:col-span-2">
                      <label htmlFor={`edit-name-${m.id}`} className="text-sm font-medium text-ink">
                        Name
                      </label>
                      <Input
                        id={`edit-name-${m.id}`}
                        value={editForm.name}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setEditForm((s) => ({ ...s, name: e.target.value }))
                        }
                        maxLength={120}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={`edit-target-${m.id}`}
                        className="text-sm font-medium text-ink"
                      >
                        Target date
                      </label>
                      <Input
                        id={`edit-target-${m.id}`}
                        type="date"
                        value={editForm.targetDate}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setEditForm((s) => ({ ...s, targetDate: e.target.value }))
                        }
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <Button type="submit" size="sm" disabled={updateMutation.isPending}>
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                    <div className="space-y-1 md:col-span-4">
                      <label htmlFor={`edit-desc-${m.id}`} className="text-sm font-medium text-ink">
                        Description
                      </label>
                      <textarea
                        id={`edit-desc-${m.id}`}
                        className="min-h-20 w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink"
                        value={editForm.description}
                        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                          setEditForm((s) => ({ ...s, description: e.target.value }))
                        }
                        maxLength={2000}
                        rows={2}
                      />
                    </div>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line/60 pt-3">
          <p className="text-sm text-muted">
            Page {Math.min(page, totalPages)} of {totalPages} · {total} total
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page <= 1 || query.isFetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page >= totalPages || query.isFetching}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>

        <Dialog
          open={Boolean(tasksMilestone)}
          onOpenChange={(open) => {
            if (!open) {
              setTasksMilestone(null);
              setLoadedTasks([]);
              setTasksPage(1);
            }
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{tasksMilestone?.name ?? 'Milestone tasks'}</DialogTitle>
              <DialogDescription>
                Tasks linked to this milestone.{' '}
                {taskTotal > 0 ? `Showing ${loadedTasks.length} of ${taskTotal}.` : ''}
              </DialogDescription>
            </DialogHeader>

            {tasksQuery.isLoading && loadedTasks.length === 0 ? (
              <LoadingState label="Loading tasks..." />
            ) : null}
            {tasksQuery.isError ? (
              <ErrorState
                title="Couldn't load tasks"
                description={getProjectErrorMessage(tasksQuery.error, 'Try again.')}
                onRetry={() => void tasksQuery.refetch()}
              />
            ) : null}
            {!tasksQuery.isLoading && !tasksQuery.isError && loadedTasks.length === 0 ? (
              <EmptyState
                title="No tasks linked"
                description="No tasks are associated with this milestone yet."
              />
            ) : null}

            <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
              {loadedTasks.map((task) => (
                <Link
                  key={task.id}
                  to={`/app/projects/${projectId}/tasks/${task.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                  className="block rounded-lg border border-line/60 p-3 hover:bg-surface-muted"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-ink">{task.title}</p>
                      <p className="text-xs text-muted">
                        {task.key} · {taskStatusLabel(task)} · {task.priority}
                      </p>
                    </div>
                    <div className="text-xs text-muted">
                      {task.assignee ? task.assignee.displayName : 'Unassigned'}
                      {task.archivedAt ? ' · Archived' : ''}
                    </div>
                  </div>
                </Link>
              ))}
            </div>

            {canLoadMoreTasks ? (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={tasksQuery.isFetching}
                  onClick={() => setTasksPage((p) => p + 1)}
                >
                  {tasksQuery.isFetching ? 'Loading...' : 'Load more'}
                </Button>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
