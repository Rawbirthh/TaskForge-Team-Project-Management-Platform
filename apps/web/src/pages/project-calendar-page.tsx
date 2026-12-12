import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { getProjectCalendar } from '@/features/calendar/calendar-api';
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
import { getProject } from '@/features/projects/project-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { buttonVariants } from '@/components/ui/button-variants';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import type { CalendarView as CalendarViewMode } from '@/types/calendar';

export function ProjectCalendarPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { selectedWorkspaceId } = useSelectedWorkspace();
  const workspaceId = selectedWorkspaceId ?? undefined;
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => parseCalendarParams(searchParams), [searchParams]);
  const range = useMemo(
    () => clampRangeToMaxDays(state.from, state.to, 62),
    [state.from, state.to],
  );

  const projectQuery = useQuery({
    queryKey: ['project', workspaceId, projectId],
    queryFn: () => getProject(workspaceId!, projectId!),
    enabled: Boolean(workspaceId && projectId),
  });

  const statusesQuery = useQuery({
    queryKey: ['workflow-statuses', workspaceId, projectId],
    queryFn: () => listWorkflowStatuses(workspaceId!, projectId!),
    enabled: Boolean(workspaceId && projectId),
  });

  const query = useQuery({
    queryKey: [
      'project-calendar',
      workspaceId,
      projectId,
      range.from,
      range.to,
      state.assigneeId,
      state.priority,
      state.statusCategory,
      state.statusId,
      state.milestoneId,
      state.archived,
    ],
    queryFn: () =>
      getProjectCalendar(workspaceId!, projectId!, {
        from: range.from,
        to: range.to,
        ...(state.assigneeId ? { assigneeId: state.assigneeId } : {}),
        ...(state.priority ? { priority: state.priority } : {}),
        ...(state.statusCategory ? { statusCategory: state.statusCategory } : {}),
        ...(state.statusId ? { statusId: state.statusId } : {}),
        ...(state.milestoneId ? { milestoneId: state.milestoneId } : {}),
        ...(state.archived ? { archived: state.archived } : {}),
      }),
    enabled: Boolean(workspaceId && projectId),
  });

  function update(patch: Partial<typeof state>) {
    setSearchParams(buildCalendarSearchParams({ ...state, ...patch }));
  }

  function setView(view: CalendarViewMode) {
    const defaults = getDefaultCalendarRange(view);
    const nextFrom = state.from || defaults.from;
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

  if (!workspaceId || !projectId) {
    return (
      <EmptyState
        title="Project not found"
        description="Select a workspace and project to view the calendar."
      />
    );
  }

  const project = projectQuery.data?.project;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-muted-foreground text-sm">
            {project ? `${project.key} · ${project.name}` : 'Project calendar'}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Project calendar</h1>
          <p className="mt-1 text-sm text-muted">
            Read-only calendar for this project's tasks and milestones.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to={`/app/projects/${projectId}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Overview
          </Link>
          <Link
            to={`/app/projects/${projectId}/tasks`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            List
          </Link>
          <Link
            to={`/app/projects/${projectId}/board`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Board
          </Link>
        </div>
      </div>

      <div className="border-border bg-card grid gap-3 rounded-lg border p-4 md:grid-cols-5">
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">Status</span>
          <select
            className="border-input bg-background w-full rounded-md border px-3 py-2"
            value={state.statusId}
            onChange={(e) => update({ statusId: e.target.value })}
          >
            <option value="">All statuses</option>
            {(statusesQuery.data?.items ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} (
                {s.category === 'IN_PROGRESS'
                  ? 'In progress'
                  : s.category === 'DONE'
                    ? 'Done'
                    : 'To do'}
                )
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
            <option value="">All categories</option>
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
          showProject={false}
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
