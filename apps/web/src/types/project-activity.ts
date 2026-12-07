import type { TaskActivityEventType } from './task-activity';

export type ProjectActivityEventType = TaskActivityEventType;

export interface ProjectActivityActor {
  id: string;
  displayName: string;
}

export interface ProjectActivityTaskRef {
  id: string;
  key: string;
  title: string;
}

export interface ProjectActivityItem {
  id: string;
  projectId: string;
  taskId: string | null;
  eventType: ProjectActivityEventType;
  actor: ProjectActivityActor;
  task: ProjectActivityTaskRef | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ProjectActivityListResponse {
  items: ProjectActivityItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
