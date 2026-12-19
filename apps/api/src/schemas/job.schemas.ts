import { z } from 'zod';

export const outboxEventTypeSchema = z.enum([
  'NOTIFICATION_REALTIME_FANOUT',
  'INVITATION_EMAIL_SEND',
  'ATTACHMENT_PENDING_CLEANUP',
  'TASK_DUE_REMINDER_DISPATCH',
  'NOTIFICATION_EMAIL_SEND',
  'TASK_RECURRENCE_DISPATCH',
  'WORKSPACE_EXPORT_GENERATE',
  'WORKSPACE_DELETION_FINALIZE',
]);

export type OutboxEventTypeValue = z.infer<typeof outboxEventTypeSchema>;

export const notificationRealtimeFanoutPayloadSchema = z.object({
  v: z.literal(1),
  notificationIds: z.array(z.string().cuid()).min(1).max(100),
});

export type NotificationRealtimeFanoutPayload = z.infer<
  typeof notificationRealtimeFanoutPayloadSchema
>;

export const invitationEmailSendPayloadSchema = z.object({
  v: z.literal(1),
  invitationId: z.string().cuid(),
  workspaceId: z.string().cuid(),
  email: z.string().email().max(320),
  workspaceName: z.string().min(1).max(120),
  inviterDisplayName: z.string().min(1).max(120),
});

export type InvitationEmailSendPayload = z.infer<typeof invitationEmailSendPayloadSchema>;

export const attachmentPendingCleanupPayloadSchema = z.object({
  v: z.literal(1),
  trigger: z.enum(['SCHEDULED', 'MANUAL']),
  olderThanMinutes: z.number().int().min(1).max(525600),
});

export type AttachmentPendingCleanupPayload = z.infer<typeof attachmentPendingCleanupPayloadSchema>;

export const taskDueReminderDispatchPayloadSchema = z.object({
  v: z.literal(1),
  trigger: z.enum(['SCHEDULED', 'MANUAL']),
  limit: z.number().int().min(1).max(500).default(100),
});

export type TaskDueReminderDispatchPayload = z.infer<typeof taskDueReminderDispatchPayloadSchema>;

export const taskRecurrenceDispatchPayloadSchema = z.object({
  v: z.literal(1),
  trigger: z.enum(['SCHEDULED', 'MANUAL', 'CATCHUP']),
  limit: z.number().int().min(1).max(200).default(100),
});

export type TaskRecurrenceDispatchPayload = z.infer<typeof taskRecurrenceDispatchPayloadSchema>;

export const workspaceExportGeneratePayloadSchema = z
  .object({
    v: z.literal(1),
    exportId: z.string().cuid(),
    workspaceId: z.string().cuid(),
    requestedByUserId: z.string().cuid(),
  })
  .strict();

export type WorkspaceExportGeneratePayload = z.infer<typeof workspaceExportGeneratePayloadSchema>;

export const workspaceDeletionFinalizePayloadSchema = z
  .object({
    v: z.literal(1),
    workspaceId: z.string().cuid(),
    scheduledFor: z.string().datetime(),
    trigger: z.enum(['SCHEDULED', 'MANUAL']),
  })
  .strict();

export type WorkspaceDeletionFinalizePayload = z.infer<
  typeof workspaceDeletionFinalizePayloadSchema
>;

export const notificationEmailTemplateDataSchema = z
  .object({
    taskKey: z.string().max(32).optional(),
    taskTitle: z.string().max(200).optional(),
    projectName: z.string().max(120).optional(),
    workspaceName: z.string().max(120).optional(),
    dueDate: z.string().max(20).optional(),
    actorDisplayName: z.string().max(120).optional(),
    appPath: z.string().min(1).max(500),
  })
  .strict();

export const notificationEmailSendPayloadSchema = z
  .object({
    v: z.literal(1),
    notificationType: z.enum(['TASK_ASSIGNED', 'TASK_MENTION', 'TASK_DUE_REMINDER']),
    recipientUserId: z.string().cuid(),
    recipientEmail: z.string().email().max(320),
    workspaceId: z.string().cuid().nullable(),
    projectId: z.string().cuid().nullable(),
    taskId: z.string().cuid().nullable(),
    dedupeKey: z.string().min(1).max(255),
    templateData: notificationEmailTemplateDataSchema,
  })
  .strict();

export type NotificationEmailSendPayload = z.infer<typeof notificationEmailSendPayloadSchema>;

export const outboxPayloadByType = {
  NOTIFICATION_REALTIME_FANOUT: notificationRealtimeFanoutPayloadSchema,
  INVITATION_EMAIL_SEND: invitationEmailSendPayloadSchema,
  ATTACHMENT_PENDING_CLEANUP: attachmentPendingCleanupPayloadSchema,
  TASK_DUE_REMINDER_DISPATCH: taskDueReminderDispatchPayloadSchema,
  NOTIFICATION_EMAIL_SEND: notificationEmailSendPayloadSchema,
  TASK_RECURRENCE_DISPATCH: taskRecurrenceDispatchPayloadSchema,
  WORKSPACE_EXPORT_GENERATE: workspaceExportGeneratePayloadSchema,
  WORKSPACE_DELETION_FINALIZE: workspaceDeletionFinalizePayloadSchema,
} as const;

export function parseOutboxPayload(type: OutboxEventTypeValue, payload: unknown) {
  return outboxPayloadByType[type].parse(payload);
}
