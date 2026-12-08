import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/features/notifications/notification-api';
import { useNotificationRealtime } from '@/features/notifications/use-notification-realtime';
import type { NotificationItem } from '@/types/notification';

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function notificationMessage(item: NotificationItem): string {
  const actor = item.actor?.displayName ?? 'Someone';
  const p = item.payload ?? {};
  const workspaceName = text(p.workspaceName);
  const projectName = text(p.projectName);
  const role = text(p.role);
  const previousRole = text(p.previousRole);
  const scope = text(p.scope);
  const change = text(p.change);

  switch (item.type) {
    case 'TASK_ASSIGNED':
      return `${actor} assigned you a task${text(p.taskKey) ? ` (${text(p.taskKey)})` : ''}.`;
    case 'TASK_MENTION':
      return `${actor} mentioned you in a task comment.`;
    case 'WORKSPACE_INVITATION':
      return `${actor} invited you to workspace${workspaceName ? ` "${workspaceName}"` : ''}.`;
    case 'TASK_WATCHED_UPDATE': {
      const kind = text(p.kind);
      const action =
        kind === 'TASK_MOVED'
          ? 'moved'
          : kind === 'TASK_ARCHIVED'
            ? 'archived'
            : kind === 'TASK_RESTORED'
              ? 'restored'
              : 'updated';
      return `${actor} ${action} a task you watch${text(p.taskKey) ? ` (${text(p.taskKey)})` : ''}.`;
    }
    case 'ACCESS_CHANGED': {
      if (scope === 'project') {
        const target = projectName ? `project "${projectName}"` : 'a project';
        if (change === 'ADDED')
          return `${actor} added you to ${target}${role ? ` as ${role}` : ''}.`;
        if (change === 'REMOVED') return `${actor} removed you from ${target}.`;
        if (change === 'ROLE_CHANGED')
          return `${actor} changed your role in ${target}${role ? ` to ${role}` : ''}${previousRole ? ` (was ${previousRole})` : ''}.`;
        return `${actor} changed your access in ${target}.`;
      }
      const target = workspaceName ? `workspace "${workspaceName}"` : 'a workspace';
      if (change === 'SUSPENDED') return `${actor} suspended your membership in ${target}.`;
      if (change === 'REMOVED') return `${actor} removed you from ${target}.`;
      if (change === 'ROLE_CHANGED')
        return `${actor} changed your role in ${target}${role ? ` to ${role}` : ''}.`;
      return `${actor} changed your access in ${target}.`;
    }
    default:
      return `${actor} sent you a notification.`;
  }
}

function notificationLink(item: NotificationItem): string {
  if (item.projectId && item.taskId) {
    return `/app/projects/${item.projectId}/tasks/${item.taskId}`;
  }
  if (item.type === 'WORKSPACE_INVITATION') {
    return '/accept-invitation';
  }
  if (item.projectId) {
    return `/app/projects/${item.projectId}`;
  }
  return '/app';
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  useNotificationRealtime(true);

  const notificationsQuery = useInfiniteQuery({
    queryKey: ['notifications', { unreadOnly: false, limit: 20 }],
    queryFn: ({ pageParam }) =>
      listNotifications({
        limit: 20,
        unreadOnly: false,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
  });

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) => markNotificationRead(notificationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const items = notificationsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const unreadCount = notificationsQuery.data?.pages[0]?.unreadCount ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Notifications</h1>
          <p className="mt-1 text-sm text-muted">
            Mentions, assignments, access changes, invitations, and watched-task updates.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => markAllMutation.mutate()}
          disabled={markAllMutation.isPending || unreadCount === 0}
        >
          <CheckCheck className="size-4" aria-hidden="true" />
          Mark all read
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="size-4" aria-hidden="true" />
            Inbox
          </CardTitle>
          <CardDescription>
            {unreadCount === 0
              ? 'You are all caught up.'
              : `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {notificationsQuery.isLoading ? (
            <p className="text-sm text-muted">Loading notifications...</p>
          ) : notificationsQuery.isError ? (
            <div className="space-y-3">
              <p className="text-sm text-danger">Could not load notifications.</p>
              <Button variant="secondary" onClick={() => void notificationsQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted">No notifications yet.</p>
          ) : (
            <div className="space-y-3">
              <ul
                className="max-h-[60vh] space-y-3 overflow-y-auto pr-1"
                aria-label="Notifications list"
              >
                {items.map((item) => {
                  const isUnread = !item.readAt;
                  return (
                    <li
                      key={item.id}
                      className={`rounded-lg border p-4 ${isUnread ? 'border-brand/30 bg-brand/5' : 'border-line bg-surface'}`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-medium text-ink">
                            {notificationMessage(item)}
                            {isUnread ? (
                              <span
                                className="ml-2 inline-block size-2 rounded-full bg-brand align-middle"
                                aria-label="Unread"
                              />
                            ) : null}
                          </p>
                          <p className="text-xs text-muted">{formatTime(item.createdAt)}</p>
                          <Link
                            to={notificationLink(item)}
                            className="inline-block text-sm text-brand underline-offset-4 hover:underline"
                            onClick={() => {
                              if (isUnread) markReadMutation.mutate(item.id);
                            }}
                          >
                            Open
                          </Link>
                        </div>
                        {isUnread ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => markReadMutation.mutate(item.id)}
                            disabled={markReadMutation.isPending}
                          >
                            Mark read
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {notificationsQuery.hasNextPage ? (
                <Button
                  variant="secondary"
                  onClick={() => void notificationsQuery.fetchNextPage()}
                  disabled={notificationsQuery.isFetchingNextPage}
                >
                  {notificationsQuery.isFetchingNextPage ? 'Loading...' : 'Load more'}
                </Button>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
