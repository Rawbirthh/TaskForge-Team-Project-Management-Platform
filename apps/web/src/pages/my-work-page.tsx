import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock3, Eye, ListTodo, UserRound } from 'lucide-react';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { listMyWorkTasks } from '@/features/my-work/my-work-api';
import { parseMyWorkParams } from '@/features/my-work/my-work-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { cn } from '@/lib/cn';
import type { MyWorkScope, MyWorkView } from '@/types/my-work';

const scopeOptions: Array<{ value: MyWorkScope; label: string; icon: typeof UserRound }> = [
  { value: 'ASSIGNED', label: 'Assigned to me', icon: UserRound },
  { value: 'WATCHING', label: 'Watching', icon: Eye },
  { value: 'CREATED', label: 'Created by me', icon: ListTodo },
];

const viewOptions: Array<{ value: MyWorkView; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'DUE_SOON', label: 'Due soon' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'RECENT', label: 'Recently updated' },
];

export function MyWorkPage() {
  const { selectedWorkspaceId } = useSelectedWorkspace();
  const workspaceId = selectedWorkspaceId ?? undefined;
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseMyWorkParams(searchParams);

  const query = useQuery({
    queryKey: ['my-work', workspaceId, filters],
    queryFn: () => listMyWorkTasks(workspaceId!, filters),
    enabled: Boolean(workspaceId),
  });

  function update(nextPatch: Record<string, string | undefined>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(nextPatch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    if (!('page' in nextPatch)) next.set('page', '1');
    setSearchParams(next);
  }

  if (!workspaceId) {
    return (
      <EmptyState
        title="Select a workspace"
        description="Choose a workspace to see tasks assigned to you, watched by you, or created by you."
      />
    );
  }

  const items = query.data?.items ?? [];
  const summary = query.data?.summary;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">My work</h1>
          <p className="mt-1 text-sm text-muted">
            Tasks across projects you can access in this workspace.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/app/projects" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Projects
          </Link>
          <Link to="/app/search" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Search
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-4" aria-hidden="true" />
              Personal task view
            </CardTitle>
            {summary ? (
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="warning">Overdue: {summary.overdueCount}</Badge>
                <Badge variant="info">Due soon: {summary.dueSoonCount}</Badge>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2" aria-label="Task scope">
            {scopeOptions.map((option) => {
              const Icon = option.icon;
              const active = filters.scope === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'border-brand bg-brand/10 text-brand'
                      : 'bg-panel border-line text-muted hover:text-ink',
                  )}
                  onClick={() =>
                    update({
                      scope: option.value === 'ASSIGNED' ? undefined : option.value,
                      page: undefined,
                    })
                  }
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2" aria-label="Task view">
            {viewOptions.map((option) => {
              const active = filters.view === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                    active
                      ? 'border-brand bg-brand/10 text-brand'
                      : 'border-line text-muted hover:text-ink',
                  )}
                  onClick={() => {
                    const patch: Record<string, string | undefined> = {
                      view: option.value === 'ACTIVE' ? undefined : option.value,
                      page: undefined,
                    };
                    // clear explicit conflicting params when switching views
                    if (option.value === 'OVERDUE') {
                      patch.due = 'OVERDUE';
                      patch.statusCategory = undefined;
                    } else if (option.value === 'DUE_SOON') {
                      patch.due = 'DUE_SOON';
                      patch.statusCategory = undefined;
                    } else if (option.value === 'COMPLETED') {
                      patch.statusCategory = 'DONE';
                      patch.due = undefined;
                    } else if (option.value === 'RECENT') {
                      patch.sort = 'updatedAt';
                      patch.direction = 'desc';
                      patch.due = undefined;
                      patch.statusCategory = undefined;
                    } else {
                      patch.due = undefined;
                      patch.statusCategory = undefined;
                      patch.sort = undefined;
                      patch.direction = undefined;
                    }
                    update(patch);
                  }}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm text-muted">
              Show archived
              <select
                className="bg-panel ml-2 rounded-md border border-line px-2 py-1 text-sm text-ink"
                value={filters.archived}
                onChange={(e) =>
                  update({
                    archived: e.target.value === 'ACTIVE' ? undefined : e.target.value,
                    page: undefined,
                  })
                }
              >
                <option value="ACTIVE">Active only</option>
                <option value="ARCHIVED">Archived only</option>
                <option value="ALL">All</option>
              </select>
            </label>
          </div>

          {query.isLoading ? <LoadingState label="Loading your tasks..." /> : null}
          {query.isError ? (
            <ErrorState
              title="Could not load My Work"
              description={query.error instanceof Error ? query.error.message : 'Please try again.'}
              onRetry={() => void query.refetch()}
            />
          ) : null}

          {!query.isLoading && !query.isError && items.length === 0 ? (
            <EmptyState
              title="No tasks found"
              description="Nothing matches this view right now. Try another scope/filter, or open Projects/Search to find work."
              action={
                <div className="flex gap-2">
                  <Link
                    to="/app/projects"
                    className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                  >
                    Browse projects
                  </Link>
                  <Link
                    to="/app/search"
                    className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                  >
                    Search workspace
                  </Link>
                </div>
              }
            />
          ) : null}

          {!query.isLoading && !query.isError && items.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Task</th>
                    <th className="px-3 py-2 font-semibold">Project</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold">Priority</th>
                    <th className="px-3 py-2 font-semibold">Due</th>
                    <th className="px-3 py-2 font-semibold">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((task) => (
                    <tr key={task.id} className="align-top">
                      <td className="px-3 py-3">
                        <Link
                          to={`/app/projects/${task.projectId}/tasks/${task.id}`}
                          className="font-medium text-brand hover:underline"
                        >
                          <span className="font-mono text-xs text-muted">{task.key}</span>{' '}
                          {task.title}
                        </Link>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {task.isAssignedToMe ? <Badge variant="neutral">Assigned</Badge> : null}
                          {task.isWatching ? <Badge variant="info">Watching</Badge> : null}
                          {task.isCreatedByMe ? <Badge variant="neutral">Created</Badge> : null}
                          {task.archivedAt ? <Badge variant="warning">Archived</Badge> : null}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <Link
                          to={`/app/projects/${task.projectId}`}
                          className="text-brand hover:underline"
                        >
                          <span className="font-mono text-xs">{task.project.key}</span>{' '}
                          {task.project.name}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={task.status.category === 'DONE' ? 'success' : 'neutral'}>
                          {task.status.name}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <Badge
                          variant={
                            task.priority === 'URGENT' || task.priority === 'HIGH'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {task.priority}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-1">
                          <span className="text-muted">{task.dueDate ?? 'No due date'}</span>
                          {task.dueState === 'OVERDUE' ? (
                            <Badge variant="danger">Overdue</Badge>
                          ) : null}
                          {task.dueState === 'DUE_SOON' ? (
                            <Badge variant="warning">Due soon</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="size-3.5" aria-hidden="true" />
                          {new Date(task.updatedAt).toLocaleString()}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {query.data ? (
            <div className="flex items-center justify-between gap-3 border-t border-line pt-4 text-sm">
              <p className="text-muted">
                Page {query.data.page} · {query.data.total} total
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={query.data.page <= 1 || query.isFetching}
                  onClick={() => update({ page: String((query.data?.page ?? 1) - 1) })}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!query.data.hasMore || query.isFetching}
                  onClick={() => update({ page: String((query.data?.page ?? 1) + 1) })}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
