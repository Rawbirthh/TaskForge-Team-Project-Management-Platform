import type { ProjectStatus, ProjectVisibility, WorkflowStatusCategory } from '@/types/project';
import type { TaskPriority } from '@/types/task';

export type SearchScope = 'all' | 'projects' | 'tasks';
export type SearchTaskState = 'ACTIVE' | 'ARCHIVED' | 'ALL';
export type SearchDueFilter = 'OVERDUE' | 'UPCOMING' | 'NONE';
export type SearchSortDirection = 'asc' | 'desc';
export type ProjectSearchSort = 'updatedAt' | 'createdAt' | 'name' | 'key';
export type TaskSearchSort = 'updatedAt' | 'createdAt' | 'dueDate' | 'priority' | 'key';

export interface ProjectSearchItem {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  updatedAt: string;
  createdAt: string;
}

export interface TaskSearchItem {
  id: string;
  workspaceId: string;
  projectId: string;
  project: { id: string; key: string; name: string };
  key: string;
  title: string;
  statusId: string;
  status: {
    id: string;
    key: string;
    name: string;
    category: WorkflowStatusCategory;
    color: string | null;
  };
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: TaskPriority;
  dueDate: string | null;
  archivedAt: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface PaginatedSearch<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface WorkspaceSearchResponse {
  query: { q: string | null; scope: SearchScope };
  projects: PaginatedSearch<ProjectSearchItem>;
  tasks: PaginatedSearch<TaskSearchItem>;
}

export interface SearchFilters {
  q?: string;
  scope?: SearchScope;
  projectPage?: number;
  projectLimit?: number;
  taskPage?: number;
  taskLimit?: number;
  projectStatus?: ProjectStatus;
  projectVisibility?: ProjectVisibility;
  projectSort?: ProjectSearchSort;
  projectDirection?: SearchSortDirection;
  projectId?: string;
  statusId?: string;
  statusCategory?: WorkflowStatusCategory;
  assigneeId?: string;
  priority?: TaskPriority;
  labelId?: string;
  due?: SearchDueFilter;
  taskState?: SearchTaskState;
  taskSort?: TaskSearchSort;
  taskDirection?: SearchSortDirection;
}
