export type ProjectVisibility = 'WORKSPACE' | 'PRIVATE';
export type ProjectStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export type ProjectRole = 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER';
export type ProjectMembershipStatus = 'ACTIVE' | 'REMOVED';
export type WorkflowStatusCategory = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type EditableProjectStatus = Exclude<ProjectStatus, 'ARCHIVED'>;

export interface ProjectSummary {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  startDate: string | null;
  targetDate: string | null;
  createdBy: { id: string; displayName: string };
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface ProjectAccess {
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  projectRole: ProjectRole | null;
  canRead: boolean;
  canManageProject: boolean;
  canManageMembers: boolean;
}

export interface ProjectMember {
  id: string;
  projectId: string;
  userId: string;
  role: ProjectRole;
  status: ProjectMembershipStatus;
  user: { id: string; displayName: string; email: string };
  createdAt: string;
  updatedAt: string;
}

export interface AddProjectMemberInput {
  userId: string;
  role?: ProjectRole;
}

export interface UpdateProjectMemberInput {
  role: ProjectRole;
}

export interface WorkflowStatus {
  id: string;
  projectId: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
  position: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStatusListResponse {
  items: WorkflowStatus[];
}

export interface CreateWorkflowStatusInput {
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color?: string | null;
}

export interface UpdateWorkflowStatusInput {
  name?: string;
  category?: WorkflowStatusCategory;
  color?: string | null;
  isActive?: boolean;
}

export interface ReorderWorkflowStatusesInput {
  statusIds: string[];
}

export interface ProjectMemberListResponse {
  items: ProjectMember[];
  page: number;
  limit: number;
  total: number;
}

export interface ProjectListResponse {
  items: ProjectSummary[];
  page: number;
  limit: number;
  total: number;
}

export interface ProjectListFilters {
  page?: number;
  limit?: number;
  status?: ProjectStatus;
  visibility?: ProjectVisibility;
  q?: string;
}

export interface ProjectMemberSummary {
  activeTotal: number;
  byRole: { MANAGER: number; CONTRIBUTOR: number; VIEWER: number };
  removedTotal: number;
}

export interface ProjectTaskSummary {
  available: boolean;
  total: number;
  byStatus: Record<string, number>;
  overdue: number;
  dueSoon: number;
}

export interface ProjectOverview {
  project: ProjectSummary;
  access: ProjectAccess;
  memberSummary: ProjectMemberSummary;
  taskSummary: ProjectTaskSummary;
  lastUpdatedAt: string;
}

export interface CreateProjectInput {
  key: string;
  name: string;
  description?: string;
  visibility: ProjectVisibility;
  startDate?: string;
  targetDate?: string;
  status: EditableProjectStatus;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string | null;
  visibility?: ProjectVisibility;
  status?: EditableProjectStatus;
  startDate?: string | null;
  targetDate?: string | null;
}
