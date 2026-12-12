export type RealtimeAck<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export interface RealtimeConnectedPayload {
  v: 1;
  userId: string;
  sessionId: string;
}

export interface RealtimeAuthorizationRevokedPayload {
  v: 1;
  scope: 'session' | 'workspace' | 'project';
  workspaceId?: string;
  projectId?: string;
  reason: 'SESSION_REVOKED' | 'WORKSPACE_ACCESS_REVOKED' | 'PROJECT_ACCESS_REVOKED';
}

export type TaskChangedKind =
  'TASK_CREATED' | 'TASK_UPDATED' | 'TASK_MOVED' | 'TASK_ARCHIVED' | 'TASK_RESTORED';

export interface TaskChangedTaskSnapshot {
  id: string;
  projectId: string;
  workspaceId: string;
  statusId: string;
  assigneeId: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  dueDate: string | null;
  startDate: string | null;
  updatedAt: string;
  archivedAt: string | null;
  boardPosition: number;
  parentTaskId: string | null;
}

export interface TaskChangedPayload {
  v: 1;
  kind: TaskChangedKind;
  workspaceId: string;
  projectId: string;
  taskId: string;
  actorUserId: string;
  occurredAt: string;
  task: TaskChangedTaskSnapshot;
  changedFields?: string[];
}

export type CommentChangedAction = 'created' | 'updated' | 'deleted' | 'reaction_updated';

export interface CommentChangedPayload {
  v: 1;
  action: CommentChangedAction;
  workspaceId: string;
  projectId: string;
  taskId: string;
  commentId: string;
  actorUserId: string;
  occurredAt: string;
}

export interface PresenceViewer {
  userId: string;
  displayName: string;
}

export interface ProjectPresencePayload {
  v: 1;
  workspaceId: string;
  projectId: string;
  viewers: PresenceViewer[];
  viewerCount: number;
  occurredAt: string;
}

export interface NotificationCreatedPayload {
  v: 1;
  notificationId: string;
  recipientUserId: string;
  type:
    | 'TASK_ASSIGNED'
    | 'TASK_MENTION'
    | 'WORKSPACE_INVITATION'
    | 'TASK_WATCHED_UPDATE'
    | 'ACCESS_CHANGED'
    | 'TASK_DUE_REMINDER'
    | 'CHAT_DM_MESSAGE';
  createdAt: string;
  workspaceId?: string;
  projectId?: string;
  taskId?: string;
  commentId?: string;
  invitationId?: string;
}

export interface NotificationUnreadCountPayload {
  v: 1;
  recipientUserId: string;
  unreadCount: number;
}

export type ChatMessageChangedAction = 'created' | 'updated' | 'deleted';

export interface ChatMessageRealtimeDto {
  id: string;
  conversationId: string;
  workspaceId: string;
  authorUserId: string;
  authorDisplayName: string;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

export interface ChatMessageChangedPayload {
  v: 1;
  action: ChatMessageChangedAction;
  workspaceId: string;
  conversationId: string;
  messageId: string;
  actorUserId: string;
  occurredAt: string;
  message: ChatMessageRealtimeDto;
}

export interface WorkspaceRoomData {
  workspaceId: string;
}

export interface ProjectRoomData {
  workspaceId: string;
  projectId: string;
}

export interface ConversationRoomData {
  workspaceId: string;
  conversationId: string;
}

export interface RealtimeServerToClientEvents {
  'realtime:connected': (payload: RealtimeConnectedPayload) => void;
  'realtime:error': (payload: { v: 1; code: string; message: string; requestId?: string }) => void;
  'realtime:authorization-revoked': (payload: RealtimeAuthorizationRevokedPayload) => void;
  'task:changed': (payload: TaskChangedPayload) => void;
  'comment:changed': (payload: CommentChangedPayload) => void;
  'presence:updated': (payload: ProjectPresencePayload) => void;
  'notification:created': (payload: NotificationCreatedPayload) => void;
  'notification:unread-count': (payload: NotificationUnreadCountPayload) => void;
  'chat:message-created': (payload: ChatMessageChangedPayload) => void;
  'chat:message-updated': (payload: ChatMessageChangedPayload) => void;
  'chat:message-deleted': (payload: ChatMessageChangedPayload) => void;
}

export interface RealtimeClientToServerEvents {
  'realtime:join-workspace': (
    payload: { v: 1; workspaceId: string },
    ack?: (response: RealtimeAck<WorkspaceRoomData>) => void,
  ) => void;
  'realtime:leave-workspace': (
    payload: { v: 1; workspaceId: string },
    ack?: (response: RealtimeAck<WorkspaceRoomData>) => void,
  ) => void;
  'realtime:join-project': (
    payload: { v: 1; workspaceId: string; projectId: string },
    ack?: (response: RealtimeAck<ProjectRoomData>) => void,
  ) => void;
  'realtime:leave-project': (
    payload: { v: 1; workspaceId: string; projectId: string },
    ack?: (response: RealtimeAck<ProjectRoomData>) => void,
  ) => void;
  'realtime:join-conversation': (
    payload: { v: 1; workspaceId: string; conversationId: string },
    ack?: (response: RealtimeAck<ConversationRoomData>) => void,
  ) => void;
  'realtime:leave-conversation': (
    payload: { v: 1; workspaceId: string; conversationId: string },
    ack?: (response: RealtimeAck<ConversationRoomData>) => void,
  ) => void;
}
