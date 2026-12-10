import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  createTaskDependency,
  deleteTaskDependency,
  listTaskDependencies,
  listTasks,
} from '@/features/projects/task-api';
import type { TaskDependencyDto, TaskDependencyRelation } from '@/types/task-dependency';

function DependencyRow(props: {
  dep: TaskDependencyDto;
  canWrite: boolean;
  pending: boolean;
  onRemove: (id: string) => void;
  onOpenTask: (taskId: string) => void;
}) {
  const { dep, canWrite, pending, onRemove, onOpenTask } = props;
  const t = dep.relatedTask;
  return (
    <li className="bg-panel flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2">
      <div className="min-w-0">
        <button
          type="button"
          className="text-left text-sm font-medium text-ink hover:underline"
          onClick={() => onOpenTask(t.id)}
        >
          <span className="text-ink-muted font-mono text-xs">{t.key}</span> {t.title}
        </button>
        <div className="text-ink-muted mt-1 flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="neutral">{t.status.name}</Badge>
          {dep.isSatisfied ? (
            <Badge variant="success">Satisfied</Badge>
          ) : (
            <Badge variant="warning">Incomplete</Badge>
          )}
          {t.archivedAt ? <Badge variant="neutral">Archived</Badge> : null}
          {t.assignee ? <span>Assignee: {t.assignee.displayName}</span> : <span>Unassigned</span>}
        </div>
      </div>
      {canWrite ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => onRemove(dep.id)}
          aria-label={`Remove dependency ${t.key}`}
        >
          Remove
        </Button>
      ) : null}
    </li>
  );
}

export function TaskDependenciesSection(props: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  canWrite: boolean;
  onOpenTask: (taskId: string) => void;
}) {
  const { workspaceId, projectId, taskId, canWrite, onOpenTask } = props;
  const queryClient = useQueryClient();

  const [relation, setRelation] = useState<TaskDependencyRelation>('BLOCKED_BY');
  const [search, setSearch] = useState('');
  const [relatedTaskId, setRelatedTaskId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const depsQuery = useQuery({
    queryKey: ['task-dependencies', workspaceId, projectId, taskId],
    queryFn: () => listTaskDependencies(workspaceId, projectId, taskId),
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks', workspaceId, projectId, 'dependency-picker'],
    queryFn: () => listTasks(workspaceId, projectId, { page: 1, limit: 50, archived: 'ACTIVE' }),
    enabled: canWrite,
  });

  const createMut = useMutation({
    mutationFn: (input: { relatedTaskId: string; relation: TaskDependencyRelation }) =>
      createTaskDependency(workspaceId, projectId, taskId, input),
    onSuccess: async () => {
      setError(null);
      setRelatedTaskId('');
      setSearch('');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['task-dependencies', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({ queryKey: ['task', workspaceId, projectId, taskId] }),
        queryClient.invalidateQueries({
          queryKey: ['task-activity', workspaceId, projectId, taskId],
        }),
      ]);
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not add dependency.');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (dependencyId: string) =>
      deleteTaskDependency(workspaceId, projectId, taskId, dependencyId),
    onSuccess: async () => {
      setError(null);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['task-dependencies', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({ queryKey: ['task', workspaceId, projectId, taskId] }),
        queryClient.invalidateQueries({
          queryKey: ['task-activity', workspaceId, projectId, taskId],
        }),
      ]);
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not remove dependency.');
    },
  });

  const options = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = (tasksQuery.data?.items ?? []).filter((t) => t.id !== taskId);
    if (!q) return items;
    return items.filter(
      (t) => t.key.toLowerCase().includes(q) || t.title.toLowerCase().includes(q),
    );
  }, [tasksQuery.data?.items, search, taskId]);

  const data = depsQuery.data;

  return (
    <Card aria-labelledby="task-dependencies-heading">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle id="task-dependencies-heading">Dependencies</CardTitle>
          {data ? (
            <Badge variant={data.blockedByIncompleteCount > 0 ? 'warning' : 'neutral'}>
              {data.blockedByIncompleteCount > 0
                ? `Blocked by ${data.blockedByIncompleteCount} incomplete`
                : 'Not blocked'}
            </Badge>
          ) : null}
        </div>
        <CardDescription>
          Track which tasks must be finished before others. Dependencies do not auto-change task
          status.
        </CardDescription>
      </CardHeader>

      <div className="space-y-4 px-6 pb-6">
        {depsQuery.isLoading ? (
          <p className="text-ink-muted text-sm">Loading dependencies...</p>
        ) : null}
        {depsQuery.isError ? (
          <p className="text-sm text-danger" role="alert">
            Could not load dependencies.
          </p>
        ) : null}

        {data ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">Blocked by</h3>
              {data.blockers.items.length === 0 ? (
                <p className="text-ink-muted text-sm">No blockers.</p>
              ) : (
                <ul className="space-y-2">
                  {data.blockers.items.map((dep) => (
                    <DependencyRow
                      key={dep.id}
                      dep={dep}
                      canWrite={canWrite}
                      pending={deleteMut.isPending}
                      onRemove={(id) => deleteMut.mutate(id)}
                      onOpenTask={onOpenTask}
                    />
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">Blocking</h3>
              {data.blocking.items.length === 0 ? (
                <p className="text-ink-muted text-sm">Not blocking other tasks.</p>
              ) : (
                <ul className="space-y-2">
                  {data.blocking.items.map((dep) => (
                    <DependencyRow
                      key={dep.id}
                      dep={dep}
                      canWrite={canWrite}
                      pending={deleteMut.isPending}
                      onRemove={(id) => deleteMut.mutate(id)}
                      onOpenTask={onOpenTask}
                    />
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {canWrite ? (
          <form
            className="space-y-3 rounded-md border border-line bg-surface p-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              if (!relatedTaskId) {
                setError('Select a related task.');
                return;
              }
              createMut.mutate({ relatedTaskId, relation });
            }}
          >
            <p className="text-sm font-medium text-ink">Add dependency</p>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="dep-relation" className="text-sm font-medium text-ink">
                  Relation
                </label>
                <select
                  id="dep-relation"
                  className="bg-panel h-10 w-full rounded-md border border-line px-3 text-sm"
                  value={relation}
                  onChange={(e) => setRelation(e.target.value as TaskDependencyRelation)}
                >
                  <option value="BLOCKED_BY">This task is blocked by</option>
                  <option value="BLOCKING">This task blocks</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="dep-search" className="text-sm font-medium text-ink">
                  Find task
                </label>
                <Input
                  id="dep-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search key or title"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="dep-task" className="text-sm font-medium text-ink">
                  Related task
                </label>
                <select
                  id="dep-task"
                  className="bg-panel h-10 w-full rounded-md border border-line px-3 text-sm"
                  value={relatedTaskId}
                  onChange={(e) => setRelatedTaskId(e.target.value)}
                >
                  <option value="">Select a task...</option>
                  {options.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.key} — {t.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {error ? (
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <div className="flex items-center gap-2">
              <Button type="submit" disabled={createMut.isPending}>
                {createMut.isPending ? 'Adding...' : 'Add dependency'}
              </Button>
              <span className="text-ink-muted text-xs">
                {relation === 'BLOCKED_BY'
                  ? 'The selected task must be done before this task is unblocked.'
                  : 'This task must be done before the selected task is unblocked.'}
              </span>
            </div>
          </form>
        ) : null}
      </div>
    </Card>
  );
}
