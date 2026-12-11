import {
  ArrowRight,
  BarChart3,
  Bell,
  CheckCircle2,
  Layers,
  ListFilter,
  MessageSquare,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const valueCards = [
  {
    icon: Layers,
    title: 'Workspaces, projects, and boards',
    description:
      'Organize work by workspace and project, then track tasks across configurable Kanban columns with clear ownership.',
  },
  {
    icon: ListFilter,
    title: 'Find work fast',
    description:
      'Search, filter, save views, and use My Work to see assigned or watched tasks without losing context.',
  },
  {
    icon: MessageSquare,
    title: 'Collaborate in context',
    description:
      'Use comments, mentions, attachments, activity history, watchers, and realtime updates where teams actually work.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure by default',
    description:
      'Short-lived access tokens, rotating refresh sessions, workspace/project authorization, and tenant-scoped API checks.',
  },
  {
    icon: Bell,
    title: 'Stay in the loop',
    description:
      'In-app notifications, reminders, and background jobs keep important changes visible without blocking requests.',
  },
  {
    icon: BarChart3,
    title: 'See delivery clearly',
    description:
      'Project and workspace analytics surface status distribution, overdue work, workload, and due-date trends.',
  },
];

const highlights = [
  'Secure auth, workspaces, roles, and project access controls',
  'Tasks, Kanban board, subtasks, milestones, dependencies, and templates',
  'Comments, attachments, activity feeds, watchers, and realtime updates',
  'Notifications, reminders, search, saved views, My Work, and analytics',
];

export function LandingPage() {
  return (
    <div>
      <section className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(55rem_35rem_at_75%_-10%,rgba(124,58,237,0.22),transparent_65%)]"
          aria-hidden="true"
        />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-8 lg:py-24">
          <div>
            <Badge variant="info">
              <Sparkles className="size-3" aria-hidden="true" />
              Portfolio-ready team project manager
            </Badge>
            <h1 className="mt-6 max-w-2xl bg-gradient-to-br from-ink via-ink to-brand bg-clip-text text-4xl font-semibold tracking-tight text-transparent sm:text-5xl">
              Plan work. Ship together.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
              TaskForge brings workspaces, projects, tasks, collaboration, and delivery visibility
              into one calm app. Built as a full-stack portfolio project with real authorization,
              realtime updates, and background processing.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/app" className={buttonVariants({ size: 'lg' })}>
                Open workspace
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link to="/register" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
                Create account
              </Link>
              <Link to="/login" className={buttonVariants({ variant: 'ghost', size: 'lg' })}>
                Sign in
              </Link>
            </div>
          </div>

          <div className="relative">
            <div
              className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-brand/10 blur-3xl"
              aria-hidden="true"
            />
            <Card className="relative border-brand/20 bg-surface/90 shadow-2xl shadow-black/40">
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>Get started quickly</CardTitle>
                  <Badge variant="success">Simple setup</Badge>
                </div>
                <CardDescription>
                  Create an account, set up a workspace, and start managing projects with your team.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm text-muted">
                <div className="bg-panel/70 rounded-xl border border-line p-4">
                  <p className="font-medium text-ink">How it works</p>
                  <ol className="mt-3 list-decimal space-y-2 pl-5">
                    <li>Create an account or sign in.</li>
                    <li>Create a workspace and add a project.</li>
                    <li>Add tasks, assign teammates, and track progress on the board.</li>
                    <li>Use search, notifications, and analytics to stay on top of work.</li>
                  </ol>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      <section id="features" className="border-y border-line bg-surface/50 py-16">
        <div className="mx-auto max-w-6xl px-4 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-brand">What you get</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              A focused workspace, without the noise
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted">
              TaskForge covers the core delivery loop: plan projects, execute tasks, collaborate
              with teammates, and track progress with trustworthy data.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {valueCards.map((card) => {
              const Icon = card.icon;
              return (
                <Card
                  key={card.title}
                  className="transition duration-200 hover:-translate-y-0.5 hover:border-brand/30"
                >
                  <CardHeader>
                    <span className="grid size-10 place-items-center rounded-lg border border-brand/20 bg-brand-soft text-brand">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <CardTitle className="mt-2">{card.title}</CardTitle>
                    <CardDescription>{card.description}</CardDescription>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div>
            <p className="text-sm font-semibold text-brand">Built for real workflows</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              From foundation to portfolio-ready MVP
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted">
              The app was built feature-by-feature with explicit specs, migrations, tests, and
              security boundaries. The API and committed MySQL data remain the source of truth;
              realtime and jobs are delivery layers.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/register" className={buttonVariants({ variant: 'secondary' })}>
                Create account
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link to="/app" className={buttonVariants({ variant: 'ghost' })}>
                Open workspace
              </Link>
            </div>
          </div>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>Feature highlights</CardTitle>
                <Badge variant="success">F1-F42</Badge>
              </div>
              <CardDescription>
                Core product slices implemented with tests and operational docs.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3">
                {highlights.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm">
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-brand"
                      aria-hidden="true"
                    />
                    <span className="text-ink">{item}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
