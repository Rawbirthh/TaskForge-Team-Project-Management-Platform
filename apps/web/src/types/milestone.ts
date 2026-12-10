export type MilestoneStatus = 'OPEN' | 'COMPLETED' | 'ARCHIVED';

export interface MilestoneProgress {
  totalTasks: number;
  completedTasks: number;
  completionPercent: number;
}

export interface Milestone {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  description: string | null;
  targetDate: string | null;
  status: MilestoneStatus;
  completedAt: string | null;
  archivedAt: string | null;
  progress: MilestoneProgress;
  overdue: boolean;
  createdBy: { id: string; displayName: string };
  createdAt: string;
  updatedAt: string;
}

export interface MilestoneListResult {
  items: Milestone[];
  page: number;
  limit: number;
  total: number;
}

export interface CreateMilestoneInput {
  name: string;
  description?: string | null;
  targetDate?: string | null;
}

export interface UpdateMilestoneInput {
  name?: string;
  description?: string | null;
  targetDate?: string | null;
}
