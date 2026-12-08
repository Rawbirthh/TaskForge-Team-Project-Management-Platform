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

export type SocketAuthInput = z.infer<typeof socketAuthSchema>;
export type RealtimeWorkspaceRoomInput = z.infer<typeof realtimeWorkspaceRoomSchema>;
export type RealtimeProjectRoomInput = z.infer<typeof realtimeProjectRoomSchema>;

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
