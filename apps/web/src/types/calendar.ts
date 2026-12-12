import type { WorkflowStatusCategory } from '@/types/project';
import type { TaskPriority } from '@/types/task';

export type CalendarScope = 'project' | 'workspace';
export type CalendarView = 'month' | 'week' | 'agenda';
export type CalendarArchivedFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';
export type CalendarStatusCategory = WorkflowStatusCategory;

export interface CalendarProjectSummary {
  id: string;
  key: string;
  name: string;
}

export interface CalendarStatusSummary {
  id: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
}

export interface CalendarAssigneeSummary {
  id: string;
  displayName: string;
}

export interface CalendarMilestoneSummary {
  id: string;
  name: string;
  targetDate: string | null;
  status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
}

export interface CalendarTaskItem {
  kind: 'task';
  id: string;
  workspaceId: string;
  projectId: string;
  project: CalendarProjectSummary;
  key: string;
  title: string;
  effectiveDate: string;
  startDate: string | null;
  dueDate: string | null;
  isStartDateOnly: boolean;
  status: CalendarStatusSummary;
  priority: TaskPriority;
  assignee: CalendarAssigneeSummary | null;
  milestone: CalendarMilestoneSummary | null;
  archivedAt: string | null;
  isOverdue: boolean;
}

export interface CalendarMilestoneItem {
  kind: 'milestone';
  id: string;
  workspaceId: string;
  projectId: string;
  project: CalendarProjectSummary;
  name: string;
  targetDate: string;
  status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
  isOverdue: boolean;
}

export interface CalendarLimits {
  maxRangeDays: number;
  maxTaskItems: number;
  maxMilestoneItems: number;
}

export interface CalendarCounts {
  taskItems: number;
  milestoneItems: number;
  omittedTaskItems: number;
  omittedMilestoneItems: number;
}

export interface CalendarResponse {
  scope: CalendarScope;
  workspaceId: string;
  projectId: string | null;
  projectIdFilter: string | null;
  from: string;
  to: string;
  timeZone: string;
  today: string;
  rangeDays: number;
  truncated: boolean;
  limits: CalendarLimits;
  counts: CalendarCounts;
  items: CalendarTaskItem[];
  milestones: CalendarMilestoneItem[];
}

export interface CalendarFilters {
  from: string;
  to: string;
  assigneeId?: string;
  priority?: TaskPriority;
  statusCategory?: CalendarStatusCategory;
  statusId?: string;
  milestoneId?: string;
  archived?: CalendarArchivedFilter;
  projectId?: string;
}
