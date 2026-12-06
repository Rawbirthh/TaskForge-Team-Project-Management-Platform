import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { listSubtasks } from '@/features/projects/task-api';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TaskForm } from '@/components/tasks/task-form';

interface TaskSubtasksSectionProps {
  workspaceId: string;
  projectId: string;
  parentTaskId: string;
  canCreate: boolean;
  isArchivedParent: boolean;
}

export function TaskSubtasksSection({
  workspaceId,
  projectId,
  parentTaskId,
  canCreate,
  isArchivedParent,
}: TaskSubtasksSectionProps) {
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState<'ACTIVE' | 'ALL'>('ACTIVE');
  const limit = 20;

  const query = useQuery({
    queryKey: ['task-subtasks', workspaceId, projectId, parentTaskId, { page, limit, archived }],
    queryFn: () => listSubtasks(workspaceId, projectId, parentTaskId, { page, limit, archived }),
  });

  const data = query.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Subtasks</CardTitle>
          <p className="mt-1 text-sm text-muted">
            {data
              ? `${data.progress.completed} of ${data.progress.total} subtasks completed`
              : 'Break this task into smaller steps.'}
          </p>
        </div>
        {canCreate && !isArchivedParent ? (
          <TaskForm workspaceId={workspaceId} projectId={projectId} parentTaskId={parentTaskId} />
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <label
            className="text-xs font-medium text-muted"
            htmlFor={`subtasks-archived-${parentTaskId}`}
          >
            Show
          </label>
          <select
            id={`subtasks-archived-${parentTaskId}`}
            className="h-9 rounded-lg border border-line bg-canvas/40 px-2 text-sm text-ink"
            value={archived}
            onChange={(e) => {
              setArchived(e.target.value as 'ACTIVE' | 'ALL');
              setPage(1);
            }}
          >
            <option value="ACTIVE">Active</option>
            <option value="ALL">Active + archived</option>
          </select>
        </div>

        {query.isLoading ? <p className="text-sm text-muted">Loading subtasks...</p> : null}
        {query.isError ? (
          <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
            <p className="text-sm text-danger">
              {getProjectErrorMessage(query.error, 'Failed to load subtasks.')}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void query.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : null}

        {!query.isLoading && !query.isError && data ? (
          data.items.length === 0 ? (
            <p className="text-sm text-muted">No subtasks yet.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {data.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <Link
                      to={`/app/projects/${projectId}/tasks/${item.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                      className="text-sm font-medium text-ink hover:text-brand hover:underline"
                    >
                      <span className="font-mono text-xs text-muted">{item.key}</span>{' '}
                      <span className="break-words">{item.title}</span>
                    </Link>
                    <p className="text-xs text-muted">
                      {item.status.name}
                      {item.archivedAt ? ' · Archived' : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{item.priority}</span>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {data && data.total > data.limit ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <p className="text-muted">
              Page {data.page} of {totalPages}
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
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}

        {isArchivedParent ? (
          <p className="text-xs text-muted">
            This parent task is archived; new subtasks cannot be added.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
