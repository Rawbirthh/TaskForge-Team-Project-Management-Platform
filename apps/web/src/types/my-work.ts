import type { WorkflowStatusCategory } from '@/types/project';
import type { TaskPriority } from '@/types/task';

export type MyWorkScope = 'ASSIGNED' | 'WATCHING' | 'CREATED';
export type MyWorkView = 'ACTIVE' | 'OVERDUE' | 'DUE_SOON' | 'COMPLETED' | 'RECENT';
export type MyWorkDueFilter = 'OVERDUE' | 'DUE_SOON' | 'NONE';
export type MyWorkArchivedFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';
export type MyWorkSort = 'dueDate' | 'updatedAt' | 'priority' | 'createdAt' | 'key' | 'project';
export type MyWorkDirection = 'asc' | 'desc';
export type MyWorkDueState = 'NONE' | 'OVERDUE' | 'DUE_SOON';

export interface MyWorkProjectRef {
  id: string;
  key: string;
  name: string;
}

export interface MyWorkStatus {
  id: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
}

export interface MyWorkPerson {
  id: string;
  displayName: string;
}

export interface MyWorkLabel {
  id: string;
  name: string;
  color: string | null;
}

export interface MyWorkTaskItem {
  id: string;
  workspaceId: string;
  projectId: string;
  project: MyWorkProjectRef;
  key: string;
  title: string;
  statusId: string;
  status: MyWorkStatus;
  assigneeId: string | null;
  assignee: MyWorkPerson | null;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  estimate: number | null;
  labels: MyWorkLabel[];
  parentTaskId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isWatching: boolean;
  isAssignedToMe: boolean;
  isCreatedByMe: boolean;
  dueState: MyWorkDueState;
}

export interface MyWorkSummary {
  scope: MyWorkScope;
  overdueCount: number;
  dueSoonCount: number;
}

export interface MyWorkTasksResponse {
  items: MyWorkTaskItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  summary: MyWorkSummary;
}

export interface MyWorkFilters {
  scope?: MyWorkScope | undefined;
  view?: MyWorkView | undefined;
  statusCategory?: WorkflowStatusCategory | undefined;
  due?: MyWorkDueFilter | undefined;
  archived?: MyWorkArchivedFilter | undefined;
  projectId?: string | undefined;
  page?: number | undefined;
  limit?: number | undefined;
  sort?: MyWorkSort | undefined;
  direction?: MyWorkDirection | undefined;
}
