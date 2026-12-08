export interface TaskWatcher {
  userId: string;
  displayName: string;
  watchedAt: string;
}

export interface TaskWatcherListResult {
  items: TaskWatcher[];
  page: number;
  limit: number;
  total: number;
}

export interface TaskWatchState {
  taskId: string;
  isWatching: boolean;
  watcherCount: number;
}
