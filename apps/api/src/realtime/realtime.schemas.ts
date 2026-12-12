import { z } from 'zod';

export const socketAuthSchema = z.object({
  token: z.string().min(1).max(4096),
});

export const realtimeWorkspaceRoomSchema = z.object({
  v: z.literal(1),
  workspaceId: z.string().cuid(),
});

export const realtimeProjectRoomSchema = z.object({
  v: z.literal(1),
  workspaceId: z.string().cuid(),
  projectId: z.string().cuid(),
});

export const realtimeConversationRoomSchema = z.object({
  v: z.literal(1),
  workspaceId: z.string().cuid(),
  conversationId: z.string().cuid(),
});

export type SocketAuthInput = z.infer<typeof socketAuthSchema>;
export type RealtimeWorkspaceRoomInput = z.infer<typeof realtimeWorkspaceRoomSchema>;
export type RealtimeProjectRoomInput = z.infer<typeof realtimeProjectRoomSchema>;
export type RealtimeConversationRoomInput = z.infer<typeof realtimeConversationRoomSchema>;

export const COMMENT_CHANGED_ACTIONS = [
  'created',
  'updated',
  'deleted',
  'reaction_updated',
] as const;

export const commentChangedActionSchema = z.enum(COMMENT_CHANGED_ACTIONS);

export const commentChangedPayloadSchema = z.object({
  v: z.literal(1),
  action: commentChangedActionSchema,
  workspaceId: z.string().cuid(),
  projectId: z.string().cuid(),
  taskId: z.string().cuid(),
  commentId: z.string().cuid(),
  actorUserId: z.string().cuid(),
  occurredAt: z.string().datetime(),
});

export const presenceViewerSchema = z.object({
  userId: z.string().cuid(),
  displayName: z.string().trim().min(1).max(80),
});

export const projectPresencePayloadSchema = z
  .object({
    v: z.literal(1),
    workspaceId: z.string().cuid(),
    projectId: z.string().cuid(),
    viewers: z.array(presenceViewerSchema).max(20),
    viewerCount: z.number().int().min(0),
    occurredAt: z.string().datetime(),
  })
  .refine((value) => value.viewerCount >= value.viewers.length, {
    message: 'viewerCount must be at least the number of returned viewers',
    path: ['viewerCount'],
  });

export const taskChangedKindSchema = z.enum([
  'TASK_CREATED',
  'TASK_UPDATED',
  'TASK_MOVED',
  'TASK_ARCHIVED',
  'TASK_RESTORED',
]);

export const taskChangedFieldSchema = z.enum([
  'title',
  'description',
  'statusId',
  'assigneeId',
  'priority',
  'startDate',
  'dueDate',
  'estimate',
  'labelIds',
  'archivedAt',
  'boardPosition',
]);

export const taskChangedPayloadSchema = z.object({
  v: z.literal(1),
  kind: taskChangedKindSchema,
  workspaceId: z.string().cuid(),
  projectId: z.string().cuid(),
  taskId: z.string().cuid(),
  actorUserId: z.string().cuid(),
  occurredAt: z.string().datetime(),
  task: z.object({
    id: z.string().cuid(),
    projectId: z.string().cuid(),
    workspaceId: z.string().cuid(),
    statusId: z.string().cuid(),
    assigneeId: z.string().cuid().nullable(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    updatedAt: z.string().datetime(),
    archivedAt: z.string().datetime().nullable(),
    boardPosition: z.number().int(),
    parentTaskId: z.string().cuid().nullable(),
  }),
  changedFields: z.array(taskChangedFieldSchema).optional(),
});

export const notificationTypeSchema = z.enum([
  'TASK_ASSIGNED',
  'TASK_MENTION',
  'WORKSPACE_INVITATION',
  'TASK_WATCHED_UPDATE',
  'ACCESS_CHANGED',
  'TASK_DUE_REMINDER',
  'CHAT_DM_MESSAGE',
]);

export const notificationCreatedPayloadSchema = z.object({
  v: z.literal(1),
  notificationId: z.string().min(1).max(64),
  recipientUserId: z.string().cuid(),
  type: notificationTypeSchema,
  createdAt: z.string().datetime(),
  workspaceId: z.string().cuid().optional(),
  projectId: z.string().cuid().optional(),
  taskId: z.string().cuid().optional(),
  commentId: z.string().cuid().optional(),
  invitationId: z.string().cuid().optional(),
});

export const notificationUnreadCountPayloadSchema = z.object({
  v: z.literal(1),
  recipientUserId: z.string().cuid(),
  unreadCount: z.number().int().min(0),
});

export const chatMessageChangedActionSchema = z.enum(['created', 'updated', 'deleted']);

export const chatMessageRealtimeDtoSchema = z.object({
  id: z.string().cuid(),
  conversationId: z.string().cuid(),
  workspaceId: z.string().cuid(),
  authorUserId: z.string().cuid(),
  authorDisplayName: z.string().trim().min(1).max(120),
  body: z.string().max(2000).nullable(),
  createdAt: z.string().datetime(),
  editedAt: z.string().datetime().nullable(),
  deletedAt: z.string().datetime().nullable(),
});

export const chatMessageChangedPayloadSchema = z.object({
  v: z.literal(1),
  action: chatMessageChangedActionSchema,
  workspaceId: z.string().cuid(),
  conversationId: z.string().cuid(),
  messageId: z.string().cuid(),
  actorUserId: z.string().cuid(),
  occurredAt: z.string().datetime(),
  message: chatMessageRealtimeDtoSchema,
});
