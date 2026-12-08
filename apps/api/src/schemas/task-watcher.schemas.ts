import { z } from 'zod';

export const taskWatcherListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const emptyBodySchema = z.object({}).strict().optional();

export type TaskWatcherListQueryInput = z.infer<typeof taskWatcherListQuerySchema>;
