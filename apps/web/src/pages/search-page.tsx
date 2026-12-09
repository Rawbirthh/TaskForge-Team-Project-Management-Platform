import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Search as SearchIcon } from 'lucide-react';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { listProjects } from '@/features/projects/project-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { searchWorkspace } from '@/features/search/search-api';
import { SavedViewsBar } from '@/components/saved-views/saved-views-bar';
import {
  searchConfigToSearchParams,
  searchParamsToSavedConfig,
} from '@/features/saved-views/saved-view-query';
import { buttonVariants } from '@/components/ui/button-variants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import { ProjectStatusBadge, ProjectVisibilityBadge } from '@/components/projects/project-badges';
import { cn } from '@/lib/cn';
import type { SearchFilters } from '@/types/search';
import type { ProjectSummary } from '@/types/project';

const selectClassName =
  'h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink transition-colors focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70';

const DEFAULT_LIMIT = 10;

function parsePositiveInt(value: string | null, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 1000 ? n : fallback;
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

function hasAnyFilter(params: URLSearchParams): boolean {
  const keys = [
    'projectStatus',
    'projectVisibility',
    'projectId',
    'statusCategory',
    'statusId',
    'assigneeId',
    'priority',
    'labelId',
    'due',
    'taskState',
  ];
  return keys.some((k) => {
    const v = params.get(k);
    return v !== null && v !== '';
  });
}

export function SearchPage() {
  const { selectedWorkspaceId } = useSelectedWorkspace();
  const workspaceId = selectedWorkspaceId ?? undefined;
  const [searchParams, setSearchParams] = useSearchParams();

  const qParam = (searchParams.get('q') ?? '').slice(0, 100);
  const [qDraft, setQDraft] = useState(qParam);
  useEffect(() => {
    setQDraft(qParam);
  }, [qParam]);
  const debouncedQ = useDebouncedValue(qDraft, 350);

  useEffect(() => {
    const normalized = debouncedQ.trim();
    const current = (searchParams.get('q') ?? '').trim();
    if (normalized === current) return;
    const next = new URLSearchParams(searchParams);
    if (normalized) next.set('q', normalized);
    else next.delete('q');
    next.set('projectPage', '1');
    next.set('taskPage', '1');
    setSearchParams(next, { replace: true });
  }, [debouncedQ, searchParams, setSearchParams]);

  const filters: SearchFilters = useMemo(() => {
    const q = (searchParams.get('q') ?? '').trim();
    const projectStatus = searchParams.get('projectStatus') as
      SearchFilters['projectStatus'] | null;
    const projectVisibility = searchParams.get('projectVisibility') as
      SearchFilters['projectVisibility'] | null;
    const projectId = searchParams.get('projectId');
    const statusId = searchParams.get('statusId');
    const statusCategory = searchParams.get('statusCategory') as
      SearchFilters['statusCategory'] | null;
    const assigneeId = searchParams.get('assigneeId');
    const priority = searchParams.get('priority') as SearchFilters['priority'] | null;
    const labelId = searchParams.get('labelId');
    const due = searchParams.get('due') as SearchFilters['due'] | null;
    const taskState =
      (searchParams.get('taskState') as SearchFilters['taskState'] | null) ?? 'ACTIVE';
    return {
      ...(q ? { q } : {}),
      scope: 'all',
      projectPage: parsePositiveInt(searchParams.get('projectPage'), 1),
      projectLimit: DEFAULT_LIMIT,
      taskPage: parsePositiveInt(searchParams.get('taskPage'), 1),
      taskLimit: DEFAULT_LIMIT,
      ...(projectStatus ? { projectStatus } : {}),
      ...(projectVisibility ? { projectVisibility } : {}),
      ...(projectId ? { projectId } : {}),
      ...(statusId ? { statusId } : {}),
      ...(statusCategory ? { statusCategory } : {}),
      ...(assigneeId ? { assigneeId } : {}),
      ...(priority ? { priority } : {}),
      ...(labelId ? { labelId } : {}),
      ...(due ? { due } : {}),
      taskState,
    };
  }, [searchParams]);

  const canSearch = Boolean(filters.q) || hasAnyFilter(searchParams);

  const searchQuery = useQuery({
    queryKey: ['workspace-search', workspaceId, filters],
    queryFn: () => searchWorkspace(workspaceId!, filters),
    enabled: Boolean(workspaceId) && canSearch,
    placeholderData: keepPreviousData,
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', workspaceId, { page: 1, limit: 50, scope: 'search-filter' }],
    queryFn: () => listProjects(workspaceId!, { page: 1, limit: 50 }),
    enabled: Boolean(workspaceId),
  });

  const selectedProjectId = filters.projectId;
  const statusesQuery = useQuery({
    queryKey: ['workflow-statuses', workspaceId, selectedProjectId],
    queryFn: () => listWorkflowStatuses(workspaceId!, selectedProjectId!),
    enabled: Boolean(workspaceId && selectedProjectId),
  });
  const labelsQuery = useQuery({
    queryKey: ['project-labels', workspaceId, selectedProjectId, 'search-filter'],
    queryFn: () => listProjectLabels(workspaceId!, selectedProjectId!, { page: 1, limit: 50 }),
    enabled: Boolean(workspaceId && selectedProjectId),
  });

  function updateParam(key: string, value: string | undefined, resetPages = true) {
    const next = new URLSearchParams(searchParams);
    if (!value) next.delete(key);
    else next.set(key, value);
    if (resetPages) {
      next.set('projectPage', '1');
      next.set('taskPage', '1');
    }
    setSearchParams(next);
  }

  function resetFilters() {
    const next = new URLSearchParams();
    const q = qDraft.trim();
    if (q) next.set('q', q);
    setSearchParams(next);
  }

  if (!workspaceId) {
    return (
      <EmptyState
        title="Select a workspace"
        description="Choose a workspace to search projects and tasks you can access."
      />
    );
  }

  const projectItems = searchQuery.data?.projects.items ?? [];
  const taskItems = searchQuery.data?.tasks.items ?? [];

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Search</h1>
        <p className="mt-1 text-sm text-muted">
          Find projects and tasks across this workspace. Results only include resources you can
          access.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SearchIcon className="size-4" aria-hidden="true" />
            Search and filters
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <SavedViewsBar
            workspaceId={workspaceId}
            surface="WORKSPACE_SEARCH"
            canSave={Boolean(workspaceId)}
            currentConfig={searchParamsToSavedConfig(searchParams)}
            onApply={(view) => {
              if (view.surface !== 'WORKSPACE_SEARCH' || view.config.schemaVersion !== 1) return;
              const next = searchConfigToSearchParams(view.config);
              setSearchParams(next);
            }}
          />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="xl:col-span-2">
              <label
                htmlFor="workspace-search-q"
                className="mb-1 block text-sm font-medium text-ink"
              >
                Search
              </label>
              <Input
                id="workspace-search-q"
                value={qDraft}
                maxLength={100}
                placeholder="Search project/task key or title"
                onChange={(e) => setQDraft(e.target.value)}
              />
            </div>
            <div>
              <label
                htmlFor="search-project-id"
                className="mb-1 block text-sm font-medium text-ink"
              >
                Project (task filter)
              </label>
              <select
                id="search-project-id"
                className={selectClassName}
                value={filters.projectId ?? ''}
                onChange={(e) => {
                  const next = new URLSearchParams(searchParams);
                  const value = e.target.value;
                  if (value) next.set('projectId', value);
                  else next.delete('projectId');
                  next.delete('statusId');
                  next.delete('labelId');
                  next.set('projectPage', '1');
                  next.set('taskPage', '1');
                  setSearchParams(next);
                }}
              >
                <option value="">All accessible projects</option>
                {(projectsQuery.data?.items ?? []).map((p: ProjectSummary) => (
                  <option key={p.id} value={p.id}>
                    {p.key} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="search-task-state"
                className="mb-1 block text-sm font-medium text-ink"
              >
                Task state
              </label>
              <select
                id="search-task-state"
                className={selectClassName}
                value={filters.taskState ?? 'ACTIVE'}
                onChange={(e) => updateParam('taskState', e.target.value)}
              >
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived</option>
                <option value="ALL">All</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="search-status-category"
                className="mb-1 block text-sm font-medium text-ink"
              >
                Status category
              </label>
              <select
                id="search-status-category"
                className={selectClassName}
                value={filters.statusCategory ?? ''}
                onChange={(e) => updateParam('statusCategory', e.target.value || undefined)}
              >
                <option value="">Any category</option>
                <option value="TODO">To do</option>
                <option value="IN_PROGRESS">In progress</option>
                <option value="DONE">Done</option>
              </select>
            </div>
            <div>
              <label htmlFor="search-status-id" className="mb-1 block text-sm font-medium text-ink">
                Workflow status (selected project)
              </label>
              <select
                id="search-status-id"
                className={selectClassName}
                value={filters.statusId ?? ''}
                disabled={!selectedProjectId}
                onChange={(e) => updateParam('statusId', e.target.value || undefined)}
              >
                <option value="">
                  {selectedProjectId ? 'Any status' : 'Select a project first'}
                </option>
                {(statusesQuery.data?.items ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="search-priority" className="mb-1 block text-sm font-medium text-ink">
                Priority
              </label>
              <select
                id="search-priority"
                className={selectClassName}
                value={filters.priority ?? ''}
                onChange={(e) => updateParam('priority', e.target.value || undefined)}
              >
                <option value="">Any priority</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <div>
              <label htmlFor="search-due" className="mb-1 block text-sm font-medium text-ink">
                Due date
              </label>
              <select
                id="search-due"
                className={selectClassName}
                value={filters.due ?? ''}
                onChange={(e) => updateParam('due', e.target.value || undefined)}
              >
                <option value="">Any due date</option>
                <option value="OVERDUE">Overdue</option>
                <option value="UPCOMING">Upcoming / today</option>
                <option value="NONE">No due date</option>
              </select>
            </div>

            <div>
              <label htmlFor="search-assignee" className="mb-1 block text-sm font-medium text-ink">
                Assignee
              </label>
              <select
                id="search-assignee"
                className={selectClassName}
                value={filters.assigneeId ?? ''}
                onChange={(e) => updateParam('assigneeId', e.target.value || undefined)}
              >
                <option value="">Anyone</option>
                <option value="UNASSIGNED">Unassigned</option>
              </select>
            </div>
            <div>
              <label htmlFor="search-label-id" className="mb-1 block text-sm font-medium text-ink">
                Label (selected project)
              </label>
              <select
                id="search-label-id"
                className={selectClassName}
                value={filters.labelId ?? ''}
                disabled={!selectedProjectId}
                onChange={(e) => updateParam('labelId', e.target.value || undefined)}
              >
                <option value="">
                  {selectedProjectId ? 'Any label' : 'Select a project first'}
                </option>
                {(labelsQuery.data?.items ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="search-project-status"
                className="mb-1 block text-sm font-medium text-ink"
              >
                Project status
              </label>
              <select
                id="search-project-status"
                className={selectClassName}
                value={filters.projectStatus ?? ''}
                onChange={(e) => updateParam('projectStatus', e.target.value || undefined)}
              >
                <option value="">All project statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused</option>
                <option value="COMPLETED">Completed</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="search-project-visibility"
                className="mb-1 block text-sm font-medium text-ink"
              >
                Project visibility
              </label>
              <select
                id="search-project-visibility"
                className={selectClassName}
                value={filters.projectVisibility ?? ''}
                onChange={(e) => updateParam('projectVisibility', e.target.value || undefined)}
              >
                <option value="">Any visibility</option>
                <option value="WORKSPACE">Workspace</option>
                <option value="PRIVATE">Private</option>
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted">
              Project-specific filters (workflow status, label) require a selected project.
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
              Clear filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {!canSearch ? (
        <EmptyState
          title="Start searching"
          description="Enter a keyword or apply a filter to search projects and tasks."
        />
      ) : searchQuery.isLoading ? (
        <LoadingState label="Searching..." />
      ) : searchQuery.isError ? (
        <ErrorState
          title="Search failed"
          description="Could not load search results."
          onRetry={() => void searchQuery.refetch()}
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Projects</CardTitle>
              <Badge variant="neutral">{searchQuery.data?.projects.total ?? 0}</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {projectItems.length === 0 ? (
                <p className="text-sm text-muted">No matching projects.</p>
              ) : (
                <ul className="space-y-2">
                  {projectItems.map((project) => (
                    <li key={project.id} className="rounded-lg border border-line p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            to={`/app/projects/${project.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                            className={cn(
                              buttonVariants({ variant: 'ghost', size: 'sm' }),
                              'h-auto px-0 font-semibold',
                            )}
                          >
                            <span className="font-mono text-xs text-muted">{project.key}</span>
                            <span className="truncate">{project.name}</span>
                          </Link>
                        </div>
                        <div className="flex gap-2">
                          <ProjectStatusBadge status={project.status} />
                          <ProjectVisibilityBadge visibility={project.visibility} />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={(filters.projectPage ?? 1) <= 1}
                  onClick={() =>
                    updateParam('projectPage', String((filters.projectPage ?? 1) - 1), false)
                  }
                >
                  Previous
                </Button>
                <span className="text-xs text-muted">Page {filters.projectPage ?? 1}</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!searchQuery.data?.projects.hasMore}
                  onClick={() =>
                    updateParam('projectPage', String((filters.projectPage ?? 1) + 1), false)
                  }
                >
                  Next
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Tasks</CardTitle>
              <Badge variant="neutral">{searchQuery.data?.tasks.total ?? 0}</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {taskItems.length === 0 ? (
                <p className="text-sm text-muted">No matching tasks.</p>
              ) : (
                <ul className="space-y-2">
                  {taskItems.map((task) => (
                    <li key={task.id} className="rounded-lg border border-line p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            to={`/app/projects/${task.projectId}/tasks/${task.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                            className="font-medium text-ink hover:underline"
                          >
                            <span className="mr-2 font-mono text-xs text-muted">{task.key}</span>
                            {task.title}
                          </Link>
                          <p className="mt-1 text-xs text-muted">
                            {task.project.key} — {task.project.name}
                            {task.assignee ? ` · ${task.assignee.displayName}` : ' · Unassigned'}
                            {task.dueDate ? ` · Due ${task.dueDate}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="neutral">{task.status.name}</Badge>
                          <Badge variant="neutral">{task.priority}</Badge>
                          {task.archivedAt ? <Badge variant="warning">Archived</Badge> : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={(filters.taskPage ?? 1) <= 1}
                  onClick={() =>
                    updateParam('taskPage', String((filters.taskPage ?? 1) - 1), false)
                  }
                >
                  Previous
                </Button>
                <span className="text-xs text-muted">Page {filters.taskPage ?? 1}</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!searchQuery.data?.tasks.hasMore}
                  onClick={() =>
                    updateParam('taskPage', String((filters.taskPage ?? 1) + 1), false)
                  }
                >
                  Next
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
