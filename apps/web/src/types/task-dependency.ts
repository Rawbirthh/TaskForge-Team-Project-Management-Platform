import type { TaskStatus, TaskAssignee } from '@/types/task';

export type TaskDependencyRelation = 'BLOCKED_BY' | 'BLOCKING';

export interface TaskDependencyRelatedTask {
  id: string;
  key: string;
  title: string;
  archivedAt: string | null;
  status: TaskStatus;
  assignee: TaskAssignee | null;
}

export interface TaskDependencyDto {
  id: string;
  relation: TaskDependencyRelation;
  relatedTask: TaskDependencyRelatedTask;
  isSatisfied: boolean;
  createdBy: TaskAssignee;
  createdAt: string;
}

export interface TaskDependencyListResult {
  taskId: string;
  blockedByIncompleteCount: number;
  blockers: { items: TaskDependencyDto[]; total: number };
  blocking: { items: TaskDependencyDto[]; total: number };
}

export interface CreateTaskDependencyInput {
  relatedTaskId: string;
  relation: TaskDependencyRelation;
}
