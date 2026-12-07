import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Link } from 'react-router';
import { listProjectActivity } from '@/features/projects/project-activity-api';
import type { ProjectActivityItem } from '@/types/project-activity';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const EVENT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All activity' },
  { value: 'TASK_CREATED', label: 'Task created' },
  { value: 'TASK_STATUS_CHANGED', label: 'Status changed' },
  { value: 'TASK_ASSIGNEE_CHANGED', label: 'Assignee changed' },
  { value: 'TASK_PRIORITY_CHANGED', label: 'Priority changed' },
  { value: 'TASK_DUE_DATE_CHANGED', label: 'Due date changed' },
  { value: 'TASK_COMMENT_CREATED', label: 'Comment added' },
  { value: 'TASK_ATTACHMENT_ADDED', label: 'Attachment added' },
  { value: 'TASK_ATTACHMENT_REMOVED', label: 'Attachment removed' },
  { value: 'TASK_ARCHIVED', label: 'Task archived' },
  { value: 'TASK_RESTORED', label: 'Task restored' },
  { value: 'PROJECT_MEMBER_ADDED', label: 'Member added' },
  { value: 'PROJECT_MEMBER_ROLE_CHANGED', label: 'Member role changed' },
  { value: 'PROJECT_MEMBER_REMOVED', label: 'Member removed' },
];

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function metadataString(metadata: Record<string, unknown> | null, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim() ? value : null;
}

function summarize(item: ProjectActivityItem): string {
  const m = item.metadata;
  switch (item.eventType) {
    case 'TASK_CREATED':
      return 'created the task';
    case 'TASK_TITLE_CHANGED': {
      const to = metadataString(m, 'toTitle');
      return to ? `renamed the task to "${to}"` : 'renamed the task';
    }
    case 'TASK_DESCRIPTION_CHANGED':
      return 'updated the task description';
    case 'TASK_STATUS_CHANGED': {
      const from = metadataString(m, 'fromStatusName');
      const to = metadataString(m, 'toStatusName');
      if (from && to) return `moved task from ${from} to ${to}`;
      return 'changed task status';
    }
    case 'TASK_ASSIGNEE_CHANGED': {
      const to = metadataString(m, 'toAssigneeName');
      const from = metadataString(m, 'fromAssigneeName');
      if (to) return `assigned the task to ${to}`;
      if (from) return `unassigned ${from} from the task`;
      return 'changed task assignee';
    }
    case 'TASK_PRIORITY_CHANGED': {
      const from = metadataString(m, 'fromPriority');
      const to = metadataString(m, 'toPriority');
      if (from && to) return `changed priority from ${from} to ${to}`;
      return 'changed task priority';
    }
    case 'TASK_START_DATE_CHANGED':
      return 'changed the start date';
    case 'TASK_DUE_DATE_CHANGED':
      return 'changed the due date';
    case 'TASK_ESTIMATE_CHANGED':
      return 'changed the estimate';
    case 'TASK_LABELS_CHANGED':
      return 'updated task labels';
    case 'TASK_ARCHIVED':
      return 'archived the task';
    case 'TASK_RESTORED':
      return 'restored the task';
    case 'TASK_COMMENT_CREATED':
      return 'added a comment';
    case 'TASK_ATTACHMENT_ADDED': {
      const name = metadataString(m, 'fileName');
      return name ? `added attachment "${name}"` : 'added an attachment';
    }
    case 'TASK_ATTACHMENT_REMOVED': {
      const name = metadataString(m, 'fileName');
      return name ? `removed attachment "${name}"` : 'removed an attachment';
    }
    case 'PROJECT_MEMBER_ADDED': {
      const name = metadataString(m, 'targetDisplayName');
      const role = metadataString(m, 'role');
      if (name && role) return `added ${name} to the project as ${role}`;
      if (name) return `added ${name} to the project`;
      return 'added a project member';
    }
    case 'PROJECT_MEMBER_ROLE_CHANGED': {
      const name = metadataString(m, 'targetDisplayName');
      const from = metadataString(m, 'fromRole');
      const to = metadataString(m, 'toRole');
      if (name && from && to) return `changed ${name}'s project role from ${from} to ${to}`;
      if (name) return `changed ${name}'s project role`;
      return 'changed a project member role';
    }
    case 'PROJECT_MEMBER_REMOVED': {
      const name = metadataString(m, 'targetDisplayName');
      return name ? `removed ${name} from the project` : 'removed a project member';
    }
    default:
      return 'updated project activity';
  }
}

export function ProjectActivityFeed({
  workspaceId,
  projectId,
}: {
  workspaceId: string;
  projectId: string;
}) {
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState('');
  const limit = 10;

  const query = useQuery({
    queryKey: [
      'workspaces',
      workspaceId,
      'projects',
      projectId,
      'activity',
      { page, limit, eventType },
    ],
    queryFn: () =>
      listProjectActivity(
        workspaceId,
        projectId,
        eventType ? { page, limit, eventType } : { page, limit },
      ),
    placeholderData: keepPreviousData,
  });

  const data = query.data;

  return (
    <Card aria-labelledby="project-activity-title">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle id="project-activity-title">Project activity</CardTitle>
            <p className="mt-1 text-sm text-muted">
              Recent task and membership changes in this project.
            </p>
          </div>
          <label className="text-sm text-muted">
            <span className="mr-2">Filter</span>
            <select
              className="text-foreground rounded-md border border-line bg-surface px-2 py-1 text-sm"
              value={eventType}
              onChange={(e) => {
                setEventType(e.target.value);
                setPage(1);
              }}
              aria-label="Filter project activity"
            >
              {EVENT_OPTIONS.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isLoading ? <p className="text-sm text-muted">Loading activity…</p> : null}
        {query.isError ? (
          <div className="space-y-2">
            <p className="text-sm text-danger" role="alert">
              Could not load project activity.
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

        {!query.isLoading && !query.isError && data && data.items.length === 0 ? (
          <p className="text-sm text-muted">No activity yet.</p>
        ) : null}

        {!query.isLoading && !query.isError && data && data.items.length > 0 ? (
          <ul className="space-y-3" aria-label="Project activity feed">
            {data.items.map((item) => (
              <li key={item.id} className="rounded-md border border-line px-3 py-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm">
                    <span className="font-medium">{item.actor.displayName}</span>{' '}
                    <span className="text-muted">{summarize(item)}</span>
                  </p>
                  <time className="text-xs text-muted" dateTime={item.createdAt}>
                    {formatDate(item.createdAt)}
                  </time>
                </div>
                {item.task ? (
                  <p className="mt-1 text-xs text-muted">
                    Task:{' '}
                    <Link
                      className="text-brand underline-offset-2 hover:underline"
                      to={`/app/projects/${projectId}/tasks/${item.task.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                    >
                      {item.task.key} — {item.task.title}
                    </Link>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {data ? (
          <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-xs text-muted">
              Page {data.page} of {data.totalPages} · {data.total} total
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={data.page <= 1 || query.isFetching}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                disabled={data.page >= data.totalPages || query.isFetching}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
