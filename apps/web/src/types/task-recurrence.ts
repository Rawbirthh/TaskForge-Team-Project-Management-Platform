export type TaskRecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type TaskRecurrenceEndType = 'NEVER' | 'ON_DATE' | 'AFTER_OCCURRENCES';
export type TaskRecurrenceStatus = 'ACTIVE' | 'PAUSED' | 'ENDED';

export interface TaskRecurrenceLabel {
  id: string;
  name: string;
  color: string | null;
}
export interface TaskRecurrenceUser {
  id: string;
  displayName: string;
  email?: string | null;
}
export interface TaskRecurrenceInstance {
  id: string;
  occurrenceDate: string;
  scheduledFor: string;
  taskId: string | null;
  status: 'GENERATED' | 'SKIPPED';
  skipReason: string | null;
  createdAt: string;
}

export interface TaskRecurrence {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  description: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  estimate: number | null;
  assignee: TaskRecurrenceUser | null;
  labels: TaskRecurrenceLabel[];
  dueOffsetDays: number;
  frequency: TaskRecurrenceFrequency;
  interval: number;
  daysOfWeek: string[] | null;
  dayOfMonth: number | null;
  timeZone: string;
  startDate: string;
  endType: TaskRecurrenceEndType;
  endDate: string | null;
  maxOccurrences: number | null;
  status: TaskRecurrenceStatus;
  pausedReason: string | null;
  nextOccurrenceAt: string | null;
  lastGeneratedAt: string | null;
  occurrenceCount: number;
  createdBy: { id: string; displayName: string } | null;
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
  recentInstances: TaskRecurrenceInstance[];
}

export interface TaskRecurrenceListResponse {
  items: TaskRecurrence[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface CreateTaskRecurrenceInput {
  title: string;
  description?: string | null;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  estimate?: number | null;
  assigneeId?: string | null;
  labelIds?: string[];
  dueOffsetDays?: number;
  frequency: TaskRecurrenceFrequency;
  interval: number;
  daysOfWeek?: string[];
  startDate: string;
  timeZone?: string;
  endType: TaskRecurrenceEndType;
  endDate?: string | null;
  maxOccurrences?: number | null;
}
export type UpdateTaskRecurrenceInput = CreateTaskRecurrenceInput & { expectedUpdatedAt: string };
