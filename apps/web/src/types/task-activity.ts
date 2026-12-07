export type TaskActivityEventType =
  | 'TASK_CREATED'
  | 'TASK_TITLE_CHANGED'
  | 'TASK_DESCRIPTION_CHANGED'
  | 'TASK_STATUS_CHANGED'
  | 'TASK_ASSIGNEE_CHANGED'
  | 'TASK_PRIORITY_CHANGED'
  | 'TASK_START_DATE_CHANGED'
  | 'TASK_DUE_DATE_CHANGED'
  | 'TASK_ESTIMATE_CHANGED'
  | 'TASK_LABELS_CHANGED'
  | 'TASK_ARCHIVED'
  | 'TASK_RESTORED'
  | 'TASK_COMMENT_CREATED'
  | 'TASK_ATTACHMENT_ADDED'
  | 'TASK_ATTACHMENT_REMOVED';

export interface TaskActivityActor {
  id: string;
  displayName: string;
}

export interface TaskActivityItem {
  id: string;
  taskId: string;
  eventType: TaskActivityEventType;
  actor: TaskActivityActor;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface TaskActivityListResponse {
  items: TaskActivityItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
