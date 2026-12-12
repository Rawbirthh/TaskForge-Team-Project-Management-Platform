export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_MENTION'
  | 'WORKSPACE_INVITATION'
  | 'TASK_WATCHED_UPDATE'
  | 'ACCESS_CHANGED'
  | 'TASK_DUE_REMINDER'
  | 'CHAT_DM_MESSAGE';

export interface NotificationActor {
  id: string;
  displayName: string;
}

export interface NotificationItem {
  id: string;
  type: NotificationType;
  createdAt: string;
  readAt: string | null;
  actor: NotificationActor | null;
  workspaceId: string | null;
  projectId: string | null;
  taskId: string | null;
  commentId: string | null;
  invitationId: string | null;
  payload: Record<string, unknown>;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
  unreadCount: number;
}

export interface NotificationUnreadCountResponse {
  unreadCount: number;
}

export interface MarkNotificationReadResponse {
  notification: { id: string; readAt: string };
  unreadCount: number;
}

export interface MarkAllNotificationsReadResponse {
  updatedCount: number;
  unreadCount: number;
}
