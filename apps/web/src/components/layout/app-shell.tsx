import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  FileStack,
  FolderKanban,
  BarChart3,
  LayoutDashboard,
  ListTodo,
  Menu,
  MessagesSquare,
  Search,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';
import { Brand } from '@/components/brand';
import { Badge } from '@/components/ui/badge';
import { WorkspaceSwitcher } from '@/components/layout/workspace-switcher';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/features/notifications/notification-api';
import { useNotificationRealtime } from '@/features/notifications/use-notification-realtime';
import type { NotificationItem } from '@/types/notification';
import { cn } from '@/lib/cn';

interface NavItem {
  label: string;
  icon: LucideIcon;
  to?: string;
  end?: boolean;
  soon?: boolean;
}

const navItems: NavItem[] = [
  { label: 'Dashboard', icon: LayoutDashboard, to: '/app', end: true },
  { label: 'Projects', icon: FolderKanban, to: '/app/projects' },
  { label: 'Templates', icon: FileStack, to: '/app/project-templates' },
  { label: 'Search', icon: Search, to: '/app/search' },
  { label: 'My work', icon: ListTodo, to: '/app/my-work' },
  { label: 'Analytics', icon: BarChart3, to: '/app/analytics' },
  { label: 'Calendar', icon: CalendarDays, to: '/app/calendar' },
  { label: 'Chat', icon: MessagesSquare, to: '/app/chat' },
];

function notificationText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function notificationMessage(item: NotificationItem): string {
  const actor = item.actor?.displayName ?? 'Someone';
  const p = item.payload ?? {};
  const workspaceName = notificationText(p.workspaceName);
  const projectName = notificationText(p.projectName);
  const role = notificationText(p.role);
  const previousRole = notificationText(p.previousRole);
  const scope = notificationText(p.scope);
  const change = notificationText(p.change);

  switch (item.type) {
    case 'TASK_ASSIGNED':
      return `${actor} assigned you a task${notificationText(p.taskKey) ? ` (${notificationText(p.taskKey)})` : ''}.`;
    case 'TASK_MENTION':
      return `${actor} mentioned you in a task comment.`;
    case 'WORKSPACE_INVITATION':
      return `${actor} invited you to workspace${workspaceName ? ` "${workspaceName}"` : ''}.`;
    case 'TASK_WATCHED_UPDATE': {
      const kind = notificationText(p.kind);
      const action =
        kind === 'TASK_MOVED'
          ? 'moved'
          : kind === 'TASK_ARCHIVED'
            ? 'archived'
            : kind === 'TASK_RESTORED'
              ? 'restored'
              : 'updated';
      return `${actor} ${action} a task you watch${notificationText(p.taskKey) ? ` (${notificationText(p.taskKey)})` : ''}.`;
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
    case 'TASK_DUE_REMINDER': {
      const taskKey = notificationText(p.taskKey);
      const dueDate = notificationText(p.dueDate);
      const kind = notificationText(p.kind);
      const when = kind === 'DUE_TOMORROW' ? 'due tomorrow' : 'due today';
      return `Reminder: ${taskKey ? `${taskKey} ` : 'A task '}is ${when}${dueDate ? ` (${dueDate})` : ''}.`;
    }
    case 'CHAT_DM_MESSAGE': {
      const sender = notificationText(p.senderDisplayName) ?? actor;
      return `${sender} sent you a direct message.`;
    }
    default:
      return `${actor} sent you a notification.`;
  }
}

function notificationLink(item: NotificationItem): string {
  if (item.type === 'CHAT_DM_MESSAGE') {
    const p = item.payload ?? {};
    const conversationId = notificationText(p.conversationId);
    const params = new URLSearchParams();
    if (item.workspaceId) params.set('workspace', item.workspaceId);
    if (conversationId) params.set('conversation', conversationId);
    const qs = params.toString();
    return qs ? `/app/chat?${qs}` : '/app/chat';
  }
  if (item.projectId && item.taskId) return `/app/projects/${item.projectId}/tasks/${item.taskId}`;
  if (item.type === 'WORKSPACE_INVITATION') return '/accept-invitation';
  if (item.projectId) return `/app/projects/${item.projectId}`;
  return '/app';
}

function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);

  useNotificationRealtime(true);
  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: getUnreadNotificationCount,
    refetchInterval: 30_000,
  });
  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  const notificationsQuery = useInfiniteQuery({
    queryKey: ['notifications', { unreadOnly: false, limit: 10, panel: true }],
    queryFn: ({ pageParam }) =>
      listNotifications({
        limit: 10,
        unreadOnly: false,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
    enabled: isNotificationsOpen,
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

  const notificationItems = notificationsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  async function handleSignOut() {
    await logout();
    void navigate('/login', { replace: true });
  }

  useEffect(() => {
    if (!isNavOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsNavOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNavOpen]);

  useEffect(() => {
    if (!isNotificationsOpen) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!notificationsRef.current?.contains(target)) {
        setIsNotificationsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsNotificationsOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isNotificationsOpen]);

  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-ink focus:shadow-lg"
      >
        Skip to content
      </a>

      {isNavOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setIsNavOpen(false)}
        />
      ) : null}

      <div className="flex min-h-dvh">
        <aside
          id="app-sidebar"
          aria-label="Main navigation"
          className={cn(
            'fixed inset-y-0 left-0 z-40 flex w-64 flex-col overflow-hidden border-r border-line bg-sidebar transition-transform lg:static lg:translate-x-0',
            isNavOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(28rem_16rem_at_35%_0%,rgba(124,58,237,0.22),transparent_70%)]"
            aria-hidden="true"
          />

          <div className="relative flex h-16 items-center border-b border-line px-5">
            <Brand />
          </div>

          <nav className="relative flex-1 space-y-1 px-3 py-4" aria-label="Workspace">
            {navItems.map((item) => {
              const Icon = item.icon;

              if (item.to) {
                return (
                  <NavLink
                    key={item.label}
                    to={item.to}
                    end={item.end ?? false}
                    onClick={() => setIsNavOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-brand/15 text-brand ring-1 ring-brand/20 ring-inset'
                          : 'text-muted hover:bg-surface-muted/70 hover:text-ink',
                      )
                    }
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              }

              return (
                <span
                  key={item.label}
                  aria-disabled="true"
                  className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-subtle"
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  <Badge variant="neutral" className="ml-auto text-[10px]">
                    Soon
                  </Badge>
                </span>
              );
            })}
          </nav>

          <div className="relative border-t border-line p-4">
            <p className="text-xs leading-5 text-subtle">TaskForge Â· Plan work, ship together.</p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-canvas/80 px-4 backdrop-blur-xl lg:px-8">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Open navigation"
              aria-controls="app-sidebar"
              aria-expanded={isNavOpen}
              onClick={() => setIsNavOpen(true)}
            >
              <Menu className="size-5" aria-hidden="true" />
            </Button>

            <WorkspaceSwitcher />

            <div className="ml-auto flex items-center gap-2">
              <div className="relative" ref={notificationsRef}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={
                    unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'
                  }
                  aria-haspopup="dialog"
                  aria-expanded={isNotificationsOpen}
                  onClick={() => setIsNotificationsOpen((open) => !open)}
                  className="relative"
                >
                  <Bell className="size-5" aria-hidden="true" />
                  {unreadCount > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] leading-4 font-semibold text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  ) : null}
                </Button>

                {isNotificationsOpen ? (
                  <div
                    role="dialog"
                    aria-label="Notifications"
                    className="absolute top-full right-0 z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface shadow-xl"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                      <div>
                        <p className="text-sm font-semibold text-ink">Notifications</p>
                        <p className="text-xs text-muted">
                          {unreadCount === 0 ? 'All caught up' : `${unreadCount} unread`}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-xs"
                        onClick={() => markAllMutation.mutate()}
                        disabled={markAllMutation.isPending || unreadCount === 0}
                      >
                        <CheckCheck className="size-3.5" aria-hidden="true" />
                        Mark all read
                      </Button>
                    </div>
                    <div className="max-h-[min(28rem,70vh)] overflow-y-auto p-2">
                      {notificationsQuery.isLoading ? (
                        <p className="px-2 py-6 text-center text-sm text-muted">Loading...</p>
                      ) : notificationsQuery.isError ? (
                        <div className="space-y-2 px-2 py-4 text-center">
                          <p className="text-sm text-danger">Could not load notifications.</p>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void notificationsQuery.refetch()}
                          >
                            Retry
                          </Button>
                        </div>
                      ) : notificationItems.length === 0 ? (
                        <p className="px-2 py-6 text-center text-sm text-muted">
                          No notifications yet.
                        </p>
                      ) : (
                        <ul className="space-y-1" aria-label="Notifications list">
                          {notificationItems.map((item) => {
                            const isUnread = !item.readAt;
                            return (
                              <li key={item.id}>
                                <div
                                  className={cn(
                                    'rounded-lg px-3 py-2 transition-colors hover:bg-surface-muted/70',
                                    isUnread && 'bg-brand/5',
                                  )}
                                >
                                  <div className="flex items-start gap-2">
                                    <span
                                      className={cn(
                                        'mt-1.5 size-2 shrink-0 rounded-full',
                                        isUnread ? 'bg-brand' : 'bg-transparent',
                                      )}
                                      aria-hidden="true"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <Link
                                        to={notificationLink(item)}
                                        className="block text-sm text-ink hover:underline"
                                        onClick={() => {
                                          if (isUnread) markReadMutation.mutate(item.id);
                                          setIsNotificationsOpen(false);
                                        }}
                                      >
                                        <span className={cn(isUnread && 'font-medium')}>
                                          {notificationMessage(item)}
                                        </span>
                                      </Link>
                                      <div className="mt-1 flex items-center justify-between gap-2">
                                        <span className="text-[11px] text-muted">
                                          {formatNotificationTime(item.createdAt)}
                                        </span>
                                        {isUnread ? (
                                          <button
                                            type="button"
                                            className="text-[11px] font-medium text-brand hover:underline"
                                            onClick={() => markReadMutation.mutate(item.id)}
                                          >
                                            Mark read
                                          </button>
                                        ) : null}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                    {notificationsQuery.hasNextPage ? (
                      <div className="border-t border-line p-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full"
                          onClick={() => void notificationsQuery.fetchNextPage()}
                          disabled={notificationsQuery.isFetchingNextPage}
                        >
                          {notificationsQuery.isFetchingNextPage ? 'Loading...' : 'Load more'}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="gap-2 px-2">
                    <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-brand to-brand-strong text-xs font-semibold text-white ring-1 ring-white/10">
                      TF
                    </span>
                    <span className="hidden text-sm font-medium sm:inline">Account</span>
                    <ChevronDown className="size-4 text-muted" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{user?.displayName ?? 'Account'}</DropdownMenuLabel>
                  {user?.email ? (
                    <DropdownMenuItem disabled className="text-muted">
                      {user.email}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void navigate('/app/profile')}>
                    Profile & security
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleSignOut()}>
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main id="main-content" className="min-w-0 flex-1">
            <div className="mx-auto w-full max-w-7xl px-4 py-8 lg:px-8 lg:py-10">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
