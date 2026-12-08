import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { listTaskWatchers, unwatchTask, watchTask } from '@/features/projects/task-api';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface TaskWatchersSectionProps {
  workspaceId: string;
  projectId: string;
  taskId: string;
  isWatching: boolean;
  watcherCount: number;
}

const PAGE_SIZE = 5;

export function TaskWatchersSection({
  workspaceId,
  projectId,
  taskId,
  isWatching,
  watcherCount,
}: TaskWatchersSectionProps) {
  const queryClient = useQueryClient();

  const watchersQuery = useInfiniteQuery({
    queryKey: ['task-watchers', workspaceId, projectId, taskId, { limit: PAGE_SIZE }],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      listTaskWatchers(workspaceId, projectId, taskId, { page: pageParam, limit: PAGE_SIZE }),
    getNextPageParam: (lastPage) => {
      const loaded = lastPage.page * lastPage.limit;
      return loaded < lastPage.total ? lastPage.page + 1 : undefined;
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async () => {
      if (isWatching) {
        return unwatchTask(workspaceId, projectId, taskId);
      }
      return watchTask(workspaceId, projectId, taskId);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['task', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['task-watchers', workspaceId, projectId, taskId],
        }),
      ]);
    },
  });

  const watchers = watchersQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const total = watchersQuery.data?.pages[0]?.total ?? watcherCount;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Watchers</CardTitle>
          <p className="mt-1 text-sm text-muted">
            {total === 1 ? '1 watcher' : `${total} watchers`}
          </p>
        </div>
        <Button
          type="button"
          variant={isWatching ? 'secondary' : 'primary'}
          size="sm"
          aria-pressed={isWatching}
          aria-label={isWatching ? 'Unwatch task' : 'Watch task'}
          disabled={toggleMutation.isPending}
          onClick={() => toggleMutation.mutate()}
        >
          {toggleMutation.isPending ? 'Saving…' : isWatching ? 'Unwatch' : 'Watch'}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {toggleMutation.isError ? (
          <p className="text-sm text-danger" role="alert">
            {getProjectErrorMessage(toggleMutation.error, 'Failed to update watcher state.')}
          </p>
        ) : null}

        {watchersQuery.isLoading ? <p className="text-sm text-muted">Loading watchers…</p> : null}
        {watchersQuery.isError ? (
          <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
            <p className="text-sm text-danger">
              {getProjectErrorMessage(watchersQuery.error, 'Failed to load watchers.')}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void watchersQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : null}

        {!watchersQuery.isLoading && !watchersQuery.isError && watchers.length === 0 ? (
          <p className="text-sm text-muted">No watchers yet.</p>
        ) : null}

        {watchers.length > 0 ? (
          <div className="max-h-64 overflow-y-auto pr-1">
            <ul className="space-y-2" aria-label="Task watchers">
              {watchers.map((watcher) => (
                <li
                  key={watcher.userId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas/30 px-3 py-2"
                >
                  <span className="text-sm text-ink">{watcher.displayName}</span>
                  <span className="text-xs text-muted">
                    Watching since {new Date(watcher.watchedAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {watchersQuery.hasNextPage ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted">
              Showing {watchers.length} of {total}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={watchersQuery.isFetchingNextPage}
              onClick={() => void watchersQuery.fetchNextPage()}
            >
              {watchersQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
