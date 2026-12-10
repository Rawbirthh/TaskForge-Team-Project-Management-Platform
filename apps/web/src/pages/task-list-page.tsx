import { useEffect } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { getProject } from '@/features/projects/project-api';
import { listTasks } from '@/features/projects/task-api';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectMembers } from '@/features/projects/project-membership-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { listMilestones } from '@/features/projects/milestone-api';
import {
  TASK_LIST_PAGE_SIZE,
  hasTaskListFilters,
  parseTaskListParams,
} from '@/features/projects/task-list-params';
import { useProjectTaskRealtime } from '@/features/projects/use-project-task-realtime';
import { ProjectPresence } from '@/components/projects/project-presence';
import { TaskListFilters } from '@/components/tasks/task-list-filters';
import { SavedViewsBar } from '@/components/saved-views/saved-views-bar';
import {
  taskListConfigToSearchParams,
  taskListStateToConfig,
} from '@/features/saved-views/saved-view-query';
import { TaskListTable } from '@/components/tasks/task-list-table';
import { buttonVariants } from '@/components/ui/button-variants';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import type { TaskListFilters as TaskListFiltersInput, TaskListSort } from '@/types/task';

export function TaskListPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();

  // A workspaceId in the URL makes deep links reliable; selection remains navigation state.
  const routeWorkspaceId = searchParams.get('workspaceId');
  const workspaceId = routeWorkspaceId ?? selectedWorkspaceId ?? undefined;

  useEffect(() => {
    if (routeWorkspaceId && routeWorkspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(routeWorkspaceId);
    }
  }, [routeWorkspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  const state = parseTaskListParams(searchParams);
  const hasFilters = hasTaskListFilters(state);
  const q = state.q.trim();

  const filters: TaskListFiltersInput = {
    page: state.page,
    limit: TASK_LIST_PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(state.statusId ? { statusId: state.statusId } : {}),
    ...(state.assigneeId ? { assigneeId: state.assigneeId } : {}),
    ...(state.priority ? { priority: state.priority } : {}),
    ...(state.labelId ? { labelId: state.labelId } : {}),
    ...(state.milestoneId ? { milestoneId: state.milestoneId } : {}),
    ...(state.due ? { due: state.due } : {}),
    archived: state.archived,
    sort: state.sort,
    direction: state.direction,
  };

  const { viewers, viewerCount } = useProjectTaskRealtime({
    workspaceId,
    projectId,
    enabled: Boolean(workspaceId && projectId),
  });

  const projectQuery = useQuery({
    queryKey: ['project', workspaceId, projectId],
    queryFn: () => getProject(workspaceId!, projectId!),
    enabled: Boolean(workspaceId && projectId),
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks', workspaceId, projectId, filters],
    queryFn: () => listTasks(workspaceId!, projectId!, filters),
    enabled: Boolean(workspaceId && projectId),
  });

  const statusesQuery = useQuery({
    queryKey: ['workflow-statuses', workspaceId, projectId],
    queryFn: () => listWorkflowStatuses(workspaceId!, projectId!),
    enabled: Boolean(workspaceId && projectId),
  });

  const labelsQuery = useQuery({
    queryKey: ['project-labels', workspaceId, projectId, 'task-list-options'],
    queryFn: () => listProjectLabels(workspaceId!, projectId!, { page: 1, limit: 50 }),
    enabled: Boolean(workspaceId && projectId),
  });

  const membersQuery = useQuery({
    queryKey: ['project-members', workspaceId, projectId, 'task-list-options'],
    queryFn: () => listProjectMembers(workspaceId!, projectId!, 1, 50, { status: 'ACTIVE' }),
    enabled: Boolean(workspaceId && projectId),
  });

  const milestonesQuery = useQuery({
    queryKey: ['project-milestones', workspaceId, projectId, 'task-list-options'],
    queryFn: () => listMilestones(workspaceId!, projectId!, { page: 1, limit: 50, status: 'ALL' }),
    enabled: Boolean(workspaceId && projectId),
  });

  function updateParams(patch: Record<string, string | undefined>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next);
  }

  function handleReset() {
    updateParams({
      q: undefined,
      statusId: undefined,
      assigneeId: undefined,
      priority: undefined,
      labelId: undefined,
      milestoneId: undefined,
      due: undefined,
      archived: undefined,
      page: undefined,
    });
  }

  function handleSort(field: TaskListSort) {
    if (state.sort === field) {
      updateParams({ direction: state.direction === 'asc' ? 'desc' : 'asc', page: undefined });
      return;
    }
    updateParams({ sort: field, page: undefined });
  }

  if (!workspaceId || !projectId) {
    return (
      <ErrorState title="Missing project" description="Open a project from the project list." />
    );
  }

  if (projectQuery.isLoading) {
    return <LoadingState label="Loading project…" />;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <ErrorState
        title="Project unavailable"
        description="This project may be unavailable or you may not have access."
        onRetry={() => void projectQuery.refetch()}
      />
    );
  }

  const project = projectQuery.data.project;
  const isProjectArchived = project.status === 'ARCHIVED';
  const backHref = `/app/projects/${projectId}?workspaceId=${encodeURIComponent(workspaceId)}`;

  const total = tasksQuery.data?.total ?? 0;
  const items = tasksQuery.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil(total / TASK_LIST_PAGE_SIZE));
  const displayPage = Math.min(state.page, totalPages);
  const rangeStart = total === 0 ? 0 : (state.page - 1) * TASK_LIST_PAGE_SIZE + 1;
  const rangeEnd = Math.min(state.page * TASK_LIST_PAGE_SIZE, total);
  const isEmptyPage = !tasksQuery.isLoading && !tasksQuery.isError && items.length === 0;
  const isOutOfRangePage = isEmptyPage && total > 0;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">
            Project <span className="font-mono">{project.key}</span>
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            {project.name} tasks
          </h1>
          <p className="mt-1 text-sm text-muted">
            {tasksQuery.isLoading
              ? 'Loading tasks…'
              : `Showing ${rangeStart}–${rangeEnd} of ${total} tasks`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProjectPresence viewers={viewers} viewerCount={viewerCount} />
          <Link
            to={`/app/projects/${projectId}/board?workspaceId=${encodeURIComponent(workspaceId)}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Board
          </Link>
          <Link to={backHref} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Back to project
          </Link>
        </div>
      </div>

      {isProjectArchived ? (
        <div
          role="status"
          className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning"
        >
          This project is archived. Tasks are read-only.
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {workspaceId && projectId ? (
            <SavedViewsBar
              workspaceId={workspaceId}
              surface="TASK_LIST"
              canSave
              currentConfig={taskListStateToConfig(projectId, state)}
              onApply={(view) => {
                if (view.surface !== 'TASK_LIST' || view.config.schemaVersion !== 1) return;
                if (!('projectId' in view.config) || typeof view.config.projectId !== 'string')
                  return;
                const params = taskListConfigToSearchParams(view.config, workspaceId);
                void navigate(`/app/projects/${view.config.projectId}/tasks?${params.toString()}`);
              }}
            />
          ) : null}
          <TaskListFilters
            state={state}
            statuses={statusesQuery.data?.items ?? []}
            labels={labelsQuery.data?.items ?? []}
            members={membersQuery.data?.items ?? []}
            milestones={milestonesQuery.data?.items ?? []}
            hasFilters={hasFilters}
            onChange={updateParams}
            onReset={handleReset}
          />

          {tasksQuery.isLoading ? <LoadingState label="Loading tasks…" /> : null}

          {tasksQuery.isError ? (
            <ErrorState
              title="Could not load tasks"
              description="This project may be unavailable or you may not have access."
              onRetry={() => void tasksQuery.refetch()}
            />
          ) : null}

          {!tasksQuery.isError && isOutOfRangePage ? (
            <EmptyState
              title="No tasks on this page"
              description="This page is beyond the available results."
              action={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => updateParams({ page: String(Math.max(1, displayPage - 1)) })}
                >
                  Go to previous page
                </Button>
              }
            />
          ) : null}

          {!tasksQuery.isError && isEmptyPage && !isOutOfRangePage ? (
            <EmptyState
              title={hasFilters ? 'No tasks match these filters' : 'No tasks yet'}
              description={
                hasFilters
                  ? 'Try a different search or clear the filters.'
                  : 'Create a task from the project page to get started.'
              }
              action={
                hasFilters ? (
                  <Button type="button" variant="secondary" size="sm" onClick={handleReset}>
                    Reset filters
                  </Button>
                ) : (
                  <Link
                    to={backHref}
                    className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                  >
                    Back to project
                  </Link>
                )
              }
            />
          ) : null}

          {!tasksQuery.isLoading && !tasksQuery.isError && items.length > 0 ? (
            <TaskListTable
              items={items}
              workspaceId={workspaceId}
              projectId={projectId}
              sort={state.sort}
              direction={state.direction}
              onSort={handleSort}
            />
          ) : null}

          {!tasksQuery.isLoading && !tasksQuery.isError && total > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
              <span>
                Page {displayPage} of {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={displayPage <= 1}
                  onClick={() => updateParams({ page: String(displayPage - 1) })}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={displayPage >= totalPages}
                  onClick={() => updateParams({ page: String(displayPage + 1) })}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
