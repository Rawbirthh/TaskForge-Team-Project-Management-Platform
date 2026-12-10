export type SavedViewSurface = 'TASK_LIST' | 'WORKSPACE_SEARCH';

export interface TaskListSavedConfig {
  schemaVersion: 1;
  projectId: string;
  q?: string;
  statusId?: string;
  assigneeId?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  labelId?: string;
  milestoneId?: string;
  due?: 'OVERDUE' | 'UPCOMING' | 'NONE';
  archived?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
  sort?: 'createdAt' | 'updatedAt' | 'dueDate' | 'priority' | 'key';
  direction?: 'asc' | 'desc';
}

export interface WorkspaceSearchSavedConfig {
  schemaVersion: 1;
  q?: string;
  projectStatus?: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
  projectVisibility?: 'WORKSPACE' | 'PRIVATE';
  projectSort?: 'updatedAt' | 'createdAt' | 'name' | 'key';
  projectDirection?: 'asc' | 'desc';
  projectId?: string;
  statusId?: string;
  statusCategory?: 'TODO' | 'IN_PROGRESS' | 'DONE';
  assigneeId?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  labelId?: string;
  due?: 'OVERDUE' | 'UPCOMING' | 'NONE';
  taskState?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
  taskSort?: 'updatedAt' | 'createdAt' | 'dueDate' | 'priority' | 'key';
  taskDirection?: 'asc' | 'desc';
}

export type SavedViewConfig = TaskListSavedConfig | WorkspaceSearchSavedConfig;

export interface SavedViewSummary {
  id: string;
  workspaceId: string;
  surface: SavedViewSurface;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export type SavedView =
  | (SavedViewSummary & {
      surface: 'TASK_LIST';
      schemaVersion: number;
      config: TaskListSavedConfig;
    })
  | (SavedViewSummary & {
      surface: 'WORKSPACE_SEARCH';
      schemaVersion: number;
      config: WorkspaceSearchSavedConfig;
    });

export interface SavedViewListResponse {
  items: SavedViewSummary[];
  page: number;
  limit: number;
  total: number;
}

export interface CreateSavedViewInput {
  name: string;
  surface: SavedViewSurface;
  config: SavedViewConfig;
}

export interface UpdateSavedViewInput {
  name?: string;
  config?: SavedViewConfig;
}
