import type { TaskListSavedConfig, WorkspaceSearchSavedConfig } from '@/types/saved-view';
import type { TaskListUrlState } from '@/features/projects/task-list-params';

export function savedViewsQueryKey(
  workspaceId: string | undefined,
  surface: 'TASK_LIST' | 'WORKSPACE_SEARCH',
) {
  return ['saved-views', workspaceId, surface] as const;
}

export function taskListStateToConfig(
  projectId: string,
  state: TaskListUrlState,
): TaskListSavedConfig {
  const config: TaskListSavedConfig = { schemaVersion: 1, projectId };
  const q = state.q.trim();
  if (q) config.q = q;
  if (state.statusId) config.statusId = state.statusId;
  if (state.assigneeId) config.assigneeId = state.assigneeId;
  if (state.priority) config.priority = state.priority;
  if (state.labelId) config.labelId = state.labelId;
  if (state.milestoneId) config.milestoneId = state.milestoneId;
  if (state.due) config.due = state.due;
  if (state.archived !== 'ACTIVE') config.archived = state.archived;
  if (state.sort !== 'updatedAt') config.sort = state.sort;
  if (state.direction !== 'desc') config.direction = state.direction;
  return config;
}

export function taskListConfigToSearchParams(
  config: TaskListSavedConfig,
  workspaceId: string,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set('workspaceId', workspaceId);
  if (config.q) params.set('q', config.q);
  if (config.statusId) params.set('statusId', config.statusId);
  if (config.assigneeId) params.set('assigneeId', config.assigneeId);
  if (config.priority) params.set('priority', config.priority);
  if (config.labelId) params.set('labelId', config.labelId);
  if (config.milestoneId) params.set('milestoneId', config.milestoneId);
  if (config.due) params.set('due', config.due);
  if (config.archived && config.archived !== 'ACTIVE') params.set('archived', config.archived);
  if (config.sort && config.sort !== 'updatedAt') params.set('sort', config.sort);
  if (config.direction && config.direction !== 'desc') params.set('direction', config.direction);
  return params;
}

export type SearchUrlState = {
  q?: string;
  projectStatus?: string;
  projectVisibility?: string;
  projectSort?: string;
  projectDirection?: string;
  projectId?: string;
  statusId?: string;
  statusCategory?: string;
  assigneeId?: string;
  priority?: string;
  labelId?: string;
  due?: string;
  taskState?: string;
  taskSort?: string;
  taskDirection?: string;
};

export function searchParamsToSavedConfig(
  searchParams: URLSearchParams,
): WorkspaceSearchSavedConfig {
  const config: WorkspaceSearchSavedConfig = { schemaVersion: 1 };
  const q = (searchParams.get('q') ?? '').trim();
  if (q) config.q = q;
  const set = (key: keyof WorkspaceSearchSavedConfig, param = key as string) => {
    const v = searchParams.get(param);
    if (v) (config as unknown as Record<string, string>)[key] = v;
  };
  set('projectStatus');
  set('projectVisibility');
  set('projectSort');
  set('projectDirection');
  set('projectId');
  set('statusId');
  set('statusCategory');
  set('assigneeId');
  set('priority');
  set('labelId');
  set('due');
  set('taskState');
  set('taskSort');
  set('taskDirection');
  return config;
}

export function searchConfigToSearchParams(config: WorkspaceSearchSavedConfig): URLSearchParams {
  const params = new URLSearchParams();
  const entries = Object.entries(config) as [string, unknown][];
  for (const [k, v] of entries) {
    if (k === 'schemaVersion') continue;
    if (typeof v === 'string' && v) params.set(k, v);
  }
  // reset pages by omission
  return params;
}

export function hasMeaningfulTaskListConfig(config: TaskListSavedConfig): boolean {
  return Boolean(
    config.q ||
    config.statusId ||
    config.assigneeId ||
    config.priority ||
    config.labelId ||
    config.milestoneId ||
    config.due ||
    (config.archived && config.archived !== 'ACTIVE') ||
    (config.sort && config.sort !== 'updatedAt') ||
    (config.direction && config.direction !== 'desc'),
  );
}

export function hasMeaningfulSearchConfig(config: WorkspaceSearchSavedConfig): boolean {
  return Object.entries(config).some(
    ([k, v]) => k !== 'schemaVersion' && typeof v === 'string' && v.length > 0,
  );
}
