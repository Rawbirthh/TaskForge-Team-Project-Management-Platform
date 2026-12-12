import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { getWorkspaceCalendar } from '@/features/calendar/calendar-api';
import {
  buildCalendarSearchParams,
  CALENDAR_ARCHIVED,
  CALENDAR_PRIORITIES,
  CALENDAR_STATUS_CATEGORIES,
  clampRangeToMaxDays,
  getDefaultCalendarRange,
  parseCalendarParams,
  shiftRange,
} from '@/features/calendar/calendar-params';
import { CalendarView } from '@/features/calendar/calendar-view';
import { listProjects } from '@/features/projects/project-api';
import { buttonVariants } from '@/components/ui/button-variants';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import type { CalendarView as CalendarViewMode } from '@/types/calendar';

export function WorkspaceCalendarPage() {
  const { selectedWorkspaceId } = useSelectedWorkspace();
  const workspaceId = selectedWorkspaceId ?? undefined;
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => parseCalendarParams(searchParams), [searchParams]);

  const range = useMemo(
    () => clampRangeToMaxDays(state.from, state.to, 62),
    [state.from, state.to],
  );

  const query = useQuery({
    queryKey: [
      'workspace-calendar',
      workspaceId,
      range.from,
      range.to,
      state.assigneeId,
      state.priority,
      state.statusCategory,
      state.milestoneId,
      state.archived,
      state.projectId,
    ],
    queryFn: () =>
      getWorkspaceCalendar(workspaceId!, {
        from: range.from,
        to: range.to,
        ...(state.assigneeId ? { assigneeId: state.assigneeId } : {}),
        ...(state.priority ? { priority: state.priority } : {}),
        ...(state.statusCategory ? { statusCategory: state.statusCategory } : {}),
        ...(state.milestoneId ? { milestoneId: state.milestoneId } : {}),
        ...(state.archived ? { archived: state.archived } : {}),
        ...(state.projectId ? { projectId: state.projectId } : {}),
      }),
    enabled: Boolean(workspaceId),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', workspaceId, 'calendar-filter'],
    queryFn: () => listProjects(workspaceId!, { page: 1, limit: 100, status: 'ACTIVE' }),
    enabled: Boolean(workspaceId),
  });

  function update(patch: Partial<typeof state>) {
    const next = { ...state, ...patch };
    setSearchParams(buildCalendarSearchParams(next));
  }

  function setView(view: CalendarViewMode) {
    const defaults = getDefaultCalendarRange(view);
    const nextFrom = state.from || defaults.from;
    // when switching view, keep current anchor but normalize to view range
    if (view === 'week') {
      const d = new Date(`${nextFrom}T00:00:00.000Z`);
      const day = d.getUTCDay();
      const diff = (day + 6) % 7;
      d.setUTCDate(d.getUTCDate() - diff);
      const from = d.toISOString().slice(0, 10);
      const toDate = new Date(`${from}T00:00:00.000Z`);
      toDate.setUTCDate(toDate.getUTCDate() + 6);
      update({ view, from, to: toDate.toISOString().slice(0, 10) });
      return;
    }
    const from = `${nextFrom.slice(0, 7)}-01`;
    const end = new Date(`${from}T00:00:00.000Z`);
    end.setUTCMonth(end.getUTCMonth() + 1);
    end.setUTCDate(0);
    update({ view, from, to: end.toISOString().slice(0, 10) });
  }

  if (!workspaceId) {
    return (
      <EmptyState
        title="Select a workspace"
        description="Choose a workspace to see calendar items across projects you can access."
      />
    );
  }

  const projects = projectsQuery.data?.items ?? [];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Calendar</h1>
          <p className="mt-1 text-sm text-muted">
            Read-only calendar across projects you can access in this workspace.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/app/my-work" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            My work
          </Link>
          <Link to="/app/projects" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Projects
          </Link>
        </div>
      </div>

      <div className="border-border bg-card grid gap-3 rounded-lg border p-4 md:grid-cols-5">
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">Project</span>
          <select
            className="border-input bg-background w-full rounded-md border px-3 py-2"
            value={state.projectId}
            onChange={(e) => update({ projectId: e.target.value })}
          >
            <option value="">All accessible projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} — {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">Status category</span>
          <select
            className="border-input bg-background w-full rounded-md border px-3 py-2"
            value={state.statusCategory}
            onChange={(e) =>
              update({ statusCategory: e.target.value as typeof state.statusCategory })
            }
          >
            <option value="">All statuses (To do, In progress, Done)</option>
            {CALENDAR_STATUS_CATEGORIES.map((v) => (
              <option key={v} value={v}>
                {v === 'IN_PROGRESS' ? 'In progress' : v === 'DONE' ? 'Done' : 'To do'}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">Priority</span>
          <select
            className="border-input bg-background w-full rounded-md border px-3 py-2"
            value={state.priority}
            onChange={(e) => update({ priority: e.target.value as typeof state.priority })}
          >
            <option value="">All priorities</option>
            {CALENDAR_PRIORITIES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">Archived</span>
          <select
            className="border-input bg-background w-full rounded-md border px-3 py-2"
            value={state.archived}
            onChange={(e) => update({ archived: e.target.value as typeof state.archived })}
          >
            {CALENDAR_ARCHIVED.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <button
            type="button"
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            onClick={() => {
              const d = getDefaultCalendarRange(state.view);
              setSearchParams(
                buildCalendarSearchParams({
                  ...state,
                  ...d,
                  assigneeId: '',
                  priority: '',
                  statusCategory: '',
                  statusId: '',
                  milestoneId: '',
                  archived: 'ACTIVE',
                  projectId: '',
                }),
              );
            }}
          >
            Clear filters
          </button>
        </div>
      </div>

      {query.isLoading ? <LoadingState label="Loading calendar..." /> : null}
      {query.isError ? (
        <ErrorState
          title="Could not load calendar"
          description="The calendar request failed. Please try again."
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.data?.calendar ? (
        <CalendarView
          calendar={query.data.calendar}
          view={state.view}
          showProject={true}
          onViewChange={setView}
          onPrev={() => {
            const next = shiftRange({ ...state, from: range.from, to: range.to }, -1);
            update(next);
          }}
          onNext={() => {
            const next = shiftRange({ ...state, from: range.from, to: range.to }, 1);
            update(next);
          }}
          onToday={() => {
            const d = getDefaultCalendarRange(state.view);
            update(d);
          }}
        />
      ) : null}
    </section>
  );
}
