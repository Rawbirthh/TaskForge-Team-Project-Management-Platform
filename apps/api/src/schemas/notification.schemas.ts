import { z } from 'zod';

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const notificationListQuerySchema = z.object({
  cursor: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: booleanQuery.optional().default(false),
});

export const notificationIdParamsSchema = z.object({
  notificationId: z.string().min(1).max(64),
});

export const emptyNotificationBodySchema = z.object({}).strict().optional();

export type NotificationListQueryInput = z.infer<typeof notificationListQuerySchema>;
export type NotificationIdParamsInput = z.infer<typeof notificationIdParamsSchema>;
