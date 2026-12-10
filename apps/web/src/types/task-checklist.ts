export interface TaskChecklistItem {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string;
  text: string;
  isCompleted: boolean;
  position: number;
  completedAt: string | null;
  completedByUserId: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskChecklistSummary {
  total: number;
  completed: number;
  remaining: number;
}

export interface TaskChecklistResponse {
  items: TaskChecklistItem[];
  summary: TaskChecklistSummary;
}
