export type RealtimeAck<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export type RealtimeScope = 'session' | 'workspace' | 'project';

export type RealtimeRevocationReason =
  'SESSION_REVOKED' | 'WORKSPACE_ACCESS_REVOKED' | 'PROJECT_ACCESS_REVOKED';

export interface RealtimeConnectedPayload {
  v: 1;
  userId: string;
  sessionId: string;
}

export interface RealtimeErrorPayload {
  v: 1;
  code: string;
  message: string;
  requestId?: string;
}

export interface RealtimeAuthorizationRevokedPayload {
  v: 1;
  scope: RealtimeScope;
  workspaceId?: string;
  projectId?: string;
  reason: RealtimeRevocationReason;
}

export type TaskChangedKind =
  'TASK_CREATED' | 'TASK_UPDATED' | 'TASK_MOVED' | 'TASK_ARCHIVED' | 'TASK_RESTORED';

export type TaskChangedField =
  | 'title'
  | 'description'
  | 'statusId'
  | 'assigneeId'
  | 'priority'
  | 'startDate'
  | 'dueDate'
  | 'estimate'
  | 'labelIds'
  | 'archivedAt'
  | 'boardPosition';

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
  changedFields?: TaskChangedField[];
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

export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_MENTION'
  | 'WORKSPACE_INVITATION'
  | 'TASK_WATCHED_UPDATE'
  | 'ACCESS_CHANGED'
  | 'TASK_DUE_REMINDER'
  | 'CHAT_DM_MESSAGE';

export interface NotificationCreatedPayload {
  v: 1;
  notificationId: string;
  recipientUserId: string;
  type: NotificationType;
  createdAt: string;
  workspaceId?: string | undefined;
  projectId?: string | undefined;
  taskId?: string | undefined;
  commentId?: string | undefined;
  invitationId?: string | undefined;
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

export interface ServerToClientEvents {
  'realtime:connected': (payload: RealtimeConnectedPayload) => void;
  'realtime:error': (payload: RealtimeErrorPayload) => void;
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

export interface ClientToServerEvents {
  'realtime:join-workspace': (
    payload: unknown,
    ack?: (response: RealtimeAck<WorkspaceRoomData>) => void,
  ) => void;
  'realtime:leave-workspace': (
    payload: unknown,
    ack?: (response: RealtimeAck<WorkspaceRoomData>) => void,
  ) => void;
  'realtime:join-project': (
    payload: unknown,
    ack?: (response: RealtimeAck<ProjectRoomData>) => void,
  ) => void;
  'realtime:leave-project': (
    payload: unknown,
    ack?: (response: RealtimeAck<ProjectRoomData>) => void,
  ) => void;
  'realtime:join-conversation': (
    payload: unknown,
    ack?: (response: RealtimeAck<ConversationRoomData>) => void,
  ) => void;
  'realtime:leave-conversation': (
    payload: unknown,
    ack?: (response: RealtimeAck<ConversationRoomData>) => void,
  ) => void;
}

export type InterServerEvents = Record<never, never>;

export interface RealtimeSocketData {
  userId: string;
  sessionId: string;
  displayName: string;
}
