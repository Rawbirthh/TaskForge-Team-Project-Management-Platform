import {
  ArrowRight,
  CheckCircle2,
  FolderKanban,
  ListTodo,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiStatusCard } from '@/features/foundation/api-status-card';
import { listWorkspaces } from '@/features/workspaces/workspace-api';
import { SetupCommandsDialog } from '@/features/foundation/setup-commands-dialog';

const readyItems = [
  {
    title: 'Accounts and sessions',
    description: 'Short-lived access tokens, rotating refresh cookies, and revocable sessions.',
  },
  {
    title: 'Workspaces and roles',
    description: 'Owners, admins, and members with server-side authorization on every request.',
  },
  {
    title: 'Projects and lifecycle',
    description: 'Create projects, set visibility, track dates, and archive or restore work.',
  },
  {
    title: 'Tasks and workflow statuses',
    description: 'Assign owners, set priorities and due dates, and move work through statuses.',
  },
  {
    title: 'Task list, filters, and sorting',
    description: 'Search and filter tasks by status, assignee, priority, label, or due date.',
  },
];

const quickLinks = [
  {
    icon: FolderKanban,
    title: 'Projects',
    description: 'Browse the projects in this workspace and open one to see its tasks.',
    to: '/app/projects',
    action: 'View projects',
  },
  {
    icon: ListTodo,
    title: 'Task planning',
    description: 'Open a project to create tasks and manage their workflow statuses.',
    to: '/app/projects',
    action: 'Go to projects',
  },
  {
    icon: Users,
    title: 'Team access',
    description: 'Invite teammates and manage workspace membership and roles.',
    to: '/app',
    action: 'Manage team',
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
            Plan projects, create tasks, and keep your team aligned. Everything here is scoped to
            the workspace selected in the header.
          </p>
        </div>
        <SetupCommandsDialog />
      </header>

      <div className="grid gap-5 lg:grid-cols-3">
        <ApiStatusCard />

        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div className="space-y-1.5">
              <CardTitle>What is ready</CardTitle>
              <CardDescription>Product capabilities available in this workspace.</CardDescription>
            </div>
            <Badge variant="success">Live</Badge>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-line">
              {readyItems.map((item) => (
                <li key={item.title} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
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

      <div className="grid gap-5 md:grid-cols-3">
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

      <div className="flex items-start gap-3 rounded-xl border border-line bg-surface/50 p-4 text-sm text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
        <p>
          The API and committed MySQL data are the source of truth. Every request is authorized on
          the server against your current workspace membership.
        </p>
      </div>
    </div>
  );
}
