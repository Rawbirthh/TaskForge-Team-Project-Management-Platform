import { z } from 'zod';
import { TaskActivityEventType } from '../generated/prisma/client.js';

export const projectActivityParamSchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().min(1),
});

export const projectActivityListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  eventType: z.nativeEnum(TaskActivityEventType).optional(),
  actorUserId: z.string().min(1).optional(),
});

export type ProjectActivityListQuery = z.infer<typeof projectActivityListQuerySchema>;
