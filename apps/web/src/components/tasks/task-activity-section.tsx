import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listTaskActivity } from '@/features/projects/task-activity-api';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { TaskActivityItem } from '@/types/task-activity';

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNullableText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asBool(value: unknown): boolean {
  return value === true;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function summarize(item: TaskActivityItem): string {
  const m: Record<string, unknown> = item.metadata ?? {};
  switch (item.eventType) {
    case 'TASK_CREATED':
      return `created this task (${asText(m.title) || 'untitled'})`;
    case 'TASK_TITLE_CHANGED':
      return `changed title from "${asText(m.fromTitle)}" to "${asText(m.toTitle)}"`;
    case 'TASK_DESCRIPTION_CHANGED': {
      const from = asBool(m.fromHasValue) ? 'set' : 'empty';
      const to = asBool(m.toHasValue) ? 'set' : 'empty';
      return `updated description (${from} → ${to})`;
    }
    case 'TASK_STATUS_CHANGED':
      return `moved status from "${asText(m.fromStatusName)}" to "${asText(m.toStatusName)}"`;
    case 'TASK_ASSIGNEE_CHANGED': {
      const from = asNullableText(m.fromAssigneeName);
      const to = asNullableText(m.toAssigneeName);
      if (!from && to) return `assigned ${to}`;
      if (from && !to) return `unassigned ${from}`;
      return `changed assignee from ${from ?? 'Unassigned'} to ${to ?? 'Unassigned'}`;
    }
    case 'TASK_PRIORITY_CHANGED':
      return `changed priority from ${asText(m.fromPriority)} to ${asText(m.toPriority)}`;
    case 'TASK_START_DATE_CHANGED':
      return `changed start date from ${asNullableText(m.fromStartDate) ?? 'none'} to ${asNullableText(m.toStartDate) ?? 'none'}`;
    case 'TASK_DUE_DATE_CHANGED':
      return `changed due date from ${asNullableText(m.fromDueDate) ?? 'none'} to ${asNullableText(m.toDueDate) ?? 'none'}`;
    case 'TASK_ESTIMATE_CHANGED': {
      const from = asNumber(m.fromEstimate);
      const to = asNumber(m.toEstimate);
      return `changed estimate from ${from ?? 'none'} to ${to ?? 'none'}`;
    }
    case 'TASK_LABELS_CHANGED': {
      const added = Array.isArray(m.added) ? m.added : [];
      const removed = Array.isArray(m.removed) ? m.removed : [];
      const addedNames = added
        .map((v) => (v && typeof v === 'object' ? asText((v as Record<string, unknown>).name) : ''))
        .filter(Boolean);
      const removedNames = removed
        .map((v) => (v && typeof v === 'object' ? asText((v as Record<string, unknown>).name) : ''))
        .filter(Boolean);
      const parts: string[] = [];
      if (addedNames.length > 0) parts.push(`added labels ${addedNames.join(', ')}`);
      if (removedNames.length > 0) parts.push(`removed labels ${removedNames.join(', ')}`);
      return parts.length > 0 ? parts.join('; ') : 'updated labels';
    }
    case 'TASK_ARCHIVED':
      return 'archived this task';
    case 'TASK_RESTORED':
      return 'restored this task';
    case 'TASK_COMMENT_CREATED':
      return 'added a comment';
    case 'TASK_ATTACHMENT_ADDED':
      return `added attachment "${asText(m.fileName) || 'file'}"`;
    case 'TASK_ATTACHMENT_REMOVED':
      return `removed attachment "${asText(m.fileName) || 'file'}"`;
    default:
      return 'updated this task';
  }
}

export function TaskActivitySection({
  workspaceId,
  projectId,
  taskId,
}: {
  workspaceId: string;
  projectId: string;
  taskId: string;
}) {
  const [page, setPage] = useState(1);
  const limit = 5;

  const query = useQuery({
    queryKey: ['task-activity', workspaceId, projectId, taskId, page, limit],
    queryFn: () => listTaskActivity(workspaceId, projectId, taskId, { page, limit }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isLoading ? (
          <div className="space-y-3" aria-label="Loading activity">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ) : query.isError ? (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-danger">
              {getProjectErrorMessage(query.error, 'Failed to load activity.')}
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
        ) : !query.data || query.data.items.length === 0 ? (
          <p className="text-sm text-muted">No activity yet.</p>
        ) : (
          <>
            <ul className="max-h-72 space-y-3 overflow-y-auto pr-1" aria-label="Task activity">
              {query.data.items.map((item) => (
                <li key={item.id} className="border-l border-line pl-3">
                  <p className="text-sm text-ink">
                    <span className="font-medium">{item.actor.displayName}</span>{' '}
                    <span>{summarize(item)}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
                  </p>
                </li>
              ))}
            </ul>
            {query.data.totalPages > 1 ? (
              <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                <p className="text-xs text-muted">
                  Page {query.data.page} of {query.data.totalPages}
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
                    disabled={page >= query.data.totalPages || query.isFetching}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
