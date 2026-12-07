import { z } from 'zod';

export const taskActivityListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type TaskActivityListQuery = z.infer<typeof taskActivityListQuerySchema>;
