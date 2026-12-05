import { ArrowRight, CheckCircle2, Layers, ListFilter, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const valueCards = [
  {
    icon: Layers,
    title: 'Plan work in one place',
    description:
      'Organize projects, tasks, and workflow statuses inside shared workspaces so the whole team sees the same plan.',
  },
  {
    icon: ListFilter,
    title: 'Find the right task fast',
    description:
      'Search, filter by status, assignee, priority, label, or due date, then sort and page through tasks without losing context.',
  },
  {
    icon: ShieldCheck,
    title: 'Built on a secure core',
    description:
      'Short-lived access tokens, rotating refresh sessions, workspace roles, and server-side authorization on every request.',
  },
];

const shipped = [
  { feature: 'Feature 5', title: 'Accounts and sessions' },
  { feature: 'Feature 7', title: 'Workspaces and roles' },
  { feature: 'Feature 10', title: 'Projects and lifecycle' },
  { feature: 'Feature 14', title: 'Tasks and workflow statuses' },
  { feature: 'Feature 16', title: 'Task list, filters, and sorting' },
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
              Built for small teams
            </Badge>
            <h1 className="mt-6 max-w-2xl bg-gradient-to-br from-ink via-ink to-brand bg-clip-text text-4xl font-semibold tracking-tight text-transparent sm:text-5xl">
              Plan work. Ship together.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
              TaskForge brings projects, tasks, priorities, and deadlines into one calm workspace —
              so your team spends less time hunting for updates and more time shipping.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/app" className={buttonVariants({ size: 'lg' })}>
                Open workspace
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a
                href="#foundation"
                className={buttonVariants({ variant: 'secondary', size: 'lg' })}
              >
                See what is ready
              </a>
            </div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6">
              <div>
                <dt className="text-xs font-medium tracking-wide text-subtle uppercase">API</dt>
                <dd className="mt-1 text-sm font-semibold text-ink">Express 5</dd>
              </div>
              <div>
                <dt className="text-xs font-medium tracking-wide text-subtle uppercase">
                  Database
                </dt>
                <dd className="mt-1 text-sm font-semibold text-ink">MySQL</dd>
              </div>
              <div>
                <dt className="text-xs font-medium tracking-wide text-subtle uppercase">
                  Frontend
                </dt>
                <dd className="mt-1 text-sm font-semibold text-ink">React 19</dd>
              </div>
            </dl>
          </div>

          <div className="relative">
            <div
              className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-brand/10 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative rounded-2xl border border-brand/20 bg-[#0b0b10] p-5 text-ink shadow-2xl shadow-black/60">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="size-2.5 rounded-full bg-danger/80" />
                <span className="size-2.5 rounded-full bg-warning/80" />
                <span className="size-2.5 rounded-full bg-success/80" />
              </div>
              <div className="mt-6 space-y-4 font-mono text-sm">
                <p>
                  <span className="text-subtle"># 1. install workspace dependencies</span>
                  <br />
                  <span className="text-brand">$</span> pnpm install
                </p>
                <p>
                  <span className="text-subtle"># 2. apply database migrations</span>
                  <br />
                  <span className="text-brand">$</span> pnpm db:migrate
                </p>
                <p>
                  <span className="text-subtle"># 3. run the API and web app together</span>
                  <br />
                  <span className="text-brand">$</span> pnpm dev
                </p>
                <p className="text-muted">
                  API <span className="text-info">http://localhost:4000</span>
                  <br />
                  Web <span className="text-info">http://localhost:5173</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="foundation" className="border-y border-line bg-surface/50 py-16">
        <div className="mx-auto max-w-6xl px-4 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-brand">What you get</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              A focused workspace, without the noise
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted">
              Every screen is built around the work your team actually does: plan projects, create
              tasks, assign owners, and track progress.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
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
            <p className="text-sm font-semibold text-brand">Progress</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              Built in dependency order
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted">
              Security and data integrity come first, then the features your team uses every day.
              Each release ships with tests and a review of its access boundaries.
            </p>
            <Link to="/app" className={buttonVariants({ variant: 'secondary', className: 'mt-6' })}>
              Open the app shell
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>Shipped so far</CardTitle>
                <Badge variant="success">Feature 16</Badge>
              </div>
              <CardDescription>
                Core accounts, workspaces, projects, and task planning are ready to use.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3">
                {shipped.map((item) => (
                  <li key={item.feature} className="flex items-center gap-3 text-sm">
                    <CheckCircle2 className="size-4 shrink-0 text-brand" aria-hidden="true" />
                    <span className="font-medium text-ink">{item.title}</span>
                    <span className="ml-auto text-xs text-subtle">{item.feature}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex items-start gap-3 rounded-lg border border-line bg-surface-muted/50 p-3 text-xs leading-5 text-muted">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                <p>
                  The API and committed MySQL data remain the source of truth. Realtime updates are
                  a delivery signal, never a second data store.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
