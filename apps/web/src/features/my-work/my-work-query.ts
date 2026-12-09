import type { WorkflowStatusCategory } from '@/types/project';
import type {
  MyWorkArchivedFilter,
  MyWorkDirection,
  MyWorkDueFilter,
  MyWorkFilters,
  MyWorkScope,
  MyWorkSort,
  MyWorkView,
} from '@/types/my-work';

export const MY_WORK_PAGE_SIZE = 20;

const scopes = new Set<MyWorkScope>(['ASSIGNED', 'WATCHING', 'CREATED']);
const views = new Set<MyWorkView>(['ACTIVE', 'OVERDUE', 'DUE_SOON', 'COMPLETED', 'RECENT']);
const archived = new Set<MyWorkArchivedFilter>(['ACTIVE', 'ARCHIVED', 'ALL']);
const sorts = new Set<MyWorkSort>([
  'dueDate',
  'updatedAt',
  'priority',
  'createdAt',
  'key',
  'project',
]);
const directions = new Set<MyWorkDirection>(['asc', 'desc']);
const statusCategories = new Set<WorkflowStatusCategory>(['TODO', 'IN_PROGRESS', 'DONE']);
const dueFilters = new Set<MyWorkDueFilter>(['OVERDUE', 'DUE_SOON', 'NONE']);

function parsePositiveInt(value: string | null, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 1000 ? n : fallback;
}

export function parseMyWorkParams(
  searchParams: URLSearchParams,
): Required<
  Pick<MyWorkFilters, 'scope' | 'view' | 'archived' | 'page' | 'limit' | 'sort' | 'direction'>
> &
  MyWorkFilters {
  const scopeRaw = searchParams.get('scope');
  const viewRaw = searchParams.get('view');
  const archivedRaw = searchParams.get('archived');
  const sortRaw = searchParams.get('sort');
  const directionRaw = searchParams.get('direction');
  const statusCategoryRaw = searchParams.get('statusCategory');
  const dueRaw = searchParams.get('due');
  const projectId = searchParams.get('projectId')?.trim() || undefined;

  const scope =
    scopeRaw && scopes.has(scopeRaw as MyWorkScope) ? (scopeRaw as MyWorkScope) : 'ASSIGNED';
  const view = viewRaw && views.has(viewRaw as MyWorkView) ? (viewRaw as MyWorkView) : 'ACTIVE';

  // view presets
  let sort: MyWorkSort =
    sortRaw && sorts.has(sortRaw as MyWorkSort) ? (sortRaw as MyWorkSort) : 'dueDate';
  let direction: MyWorkDirection =
    directionRaw && directions.has(directionRaw as MyWorkDirection)
      ? (directionRaw as MyWorkDirection)
      : 'asc';
  let statusCategory =
    statusCategoryRaw && statusCategories.has(statusCategoryRaw as WorkflowStatusCategory)
      ? (statusCategoryRaw as WorkflowStatusCategory)
      : undefined;
  let due =
    dueRaw && dueFilters.has(dueRaw as MyWorkDueFilter) ? (dueRaw as MyWorkDueFilter) : undefined;

  if (view === 'OVERDUE') due = 'OVERDUE';
  if (view === 'DUE_SOON') due = 'DUE_SOON';
  if (view === 'COMPLETED') statusCategory = 'DONE';
  if (view === 'RECENT') {
    sort = 'updatedAt';
    direction = 'desc';
  }

  return {
    scope,
    view,
    archived:
      archivedRaw && archived.has(archivedRaw as MyWorkArchivedFilter)
        ? (archivedRaw as MyWorkArchivedFilter)
        : 'ACTIVE',
    page: parsePositiveInt(searchParams.get('page'), 1),
    limit: parsePositiveInt(searchParams.get('limit'), MY_WORK_PAGE_SIZE),
    sort,
    direction,
    ...(statusCategory ? { statusCategory } : {}),
    ...(due ? { due } : {}),
    ...(projectId ? { projectId } : {}),
  };
}

export function buildMyWorkSearchParams(filters: MyWorkFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.scope && filters.scope !== 'ASSIGNED') params.set('scope', filters.scope);
  if (filters.view && filters.view !== 'ACTIVE') params.set('view', filters.view);
  if (filters.archived && filters.archived !== 'ACTIVE') params.set('archived', filters.archived);
  if (filters.statusCategory) params.set('statusCategory', filters.statusCategory);
  if (filters.due) params.set('due', filters.due);
  if (filters.projectId) params.set('projectId', filters.projectId);
  if (filters.page && filters.page !== 1) params.set('page', String(filters.page));
  if (filters.limit && filters.limit !== MY_WORK_PAGE_SIZE)
    params.set('limit', String(filters.limit));
  if (filters.sort && filters.sort !== 'dueDate') params.set('sort', filters.sort);
  if (filters.direction && filters.direction !== 'asc') params.set('direction', filters.direction);
  return params;
}
