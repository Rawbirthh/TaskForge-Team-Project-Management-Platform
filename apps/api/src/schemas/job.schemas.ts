import { z } from 'zod';

export const outboxEventTypeSchema = z.enum([
  'NOTIFICATION_REALTIME_FANOUT',
  'INVITATION_EMAIL_SEND',
  'ATTACHMENT_PENDING_CLEANUP',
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

export const outboxPayloadByType = {
  NOTIFICATION_REALTIME_FANOUT: notificationRealtimeFanoutPayloadSchema,
  INVITATION_EMAIL_SEND: invitationEmailSendPayloadSchema,
  ATTACHMENT_PENDING_CLEANUP: attachmentPendingCleanupPayloadSchema,
} as const;

export function parseOutboxPayload(type: OutboxEventTypeValue, payload: unknown) {
  return outboxPayloadByType[type].parse(payload);
}
