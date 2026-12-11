import {
  ArrowRight,
  BarChart3,
  Bell,
  FolderKanban,
  ListTodo,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { listWorkspaces } from '@/features/workspaces/workspace-api';

const highlights = [
  {
    title: 'Projects and task workflows',
    description:
      'Create projects, configure workflow statuses, and manage tasks from list and Kanban board views.',
  },
  {
    title: 'Collaboration in context',
    description:
      'Use comments, mentions, attachments, watchers, and activity history to keep work moving.',
  },
  {
    title: 'Realtime and notifications',
    description:
      'Get live task/comment updates, in-app notifications, and reminder-driven follow-ups.',
  },
  {
    title: 'Find and track work',
    description:
      'Use search, My Work, saved views, and analytics to understand what needs attention.',
  },
];

const quickLinks = [
  {
    icon: FolderKanban,
    title: 'Projects',
    description: 'Open your workspace projects, boards, and task lists.',
    to: '/app/projects',
    action: 'View projects',
  },
  {
    icon: ListTodo,
    title: 'My work',
    description: 'See tasks assigned to you, watched tasks, and due-soon work.',
    to: '/app/my-work',
    action: 'Open My Work',
  },
  {
    icon: Search,
    title: 'Search',
    description: 'Find tasks and projects across the workspace quickly.',
    to: '/app/search',
    action: 'Search workspace',
  },
  {
    icon: BarChart3,
    title: 'Analytics',
    description: 'Review workspace delivery trends, workload, and overdue work.',
    to: '/app/analytics',
    action: 'View analytics',
  },
  {
    icon: Bell,
    title: 'Notifications',
    description: 'Catch up on mentions, assignments, and watched-task updates.',
    to: '/app/notifications',
    action: 'Open notifications',
  },
];

export function DashboardPage() {
  const { data: workspaces } = useQuery({
    queryKey: ['workspaces', { scope: 'dashboard' }],
    queryFn: () => listWorkspaces(1, 1),
  });

  return (
    <div className="space-y-8">
      {workspaces && workspaces.items.length === 0 ? (
        <Card className="border-brand/25 bg-brand-soft/40">
          <CardHeader className="flex-row items-start gap-4">
            <span className="grid size-10 place-items-center rounded-xl bg-brand-strong/20 text-brand">
              <Sparkles className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <CardTitle>Create your first workspace</CardTitle>
              <CardDescription>
                Workspaces keep projects, tasks, and teammates organized. Create one to get started.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Link
              to="/app/workspaces/new"
              className={buttonVariants({ variant: 'primary', size: 'sm', className: 'w-fit' })}
            >
              Create workspace
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-muted">Workspace</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Dashboard</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Plan projects, track tasks, collaborate with your team, and keep delivery visible in one
            workspace.
          </p>
        </div>
        <Link to="/app/projects" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          Open projects
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </header>

      <div className="grid gap-5">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div className="space-y-1.5">
              <CardTitle>Workspace overview</CardTitle>
              <CardDescription>What you can do in TaskForge.</CardDescription>
            </div>
            <Badge variant="success">Live</Badge>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-line">
              {highlights.map((item) => (
                <li key={item.title} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">{item.title}</p>
                    <p className="mt-0.5 text-sm leading-6 text-muted">{item.description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {quickLinks.map((link) => {
          const Icon = link.icon;
          return (
            <Card key={link.title} className="group flex flex-col">
              <CardHeader>
                <span className="grid size-10 place-items-center rounded-lg border border-line bg-surface-muted text-brand">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <CardTitle className="mt-2">{link.title}</CardTitle>
                <CardDescription>{link.description}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto">
                <Link
                  to={link.to}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand transition-colors hover:text-ink"
                >
                  {link.action}
                  <ArrowRight
                    className="size-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
