import { z } from 'zod';
import { taskDueFilterSchema, taskPrioritySchema } from './task.schemas.js';

export const boardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: taskPrioritySchema.optional(),
  labelId: z.string().min(1).max(64).optional(),
  milestoneId: z.string().min(1).max(64).optional(),
  due: taskDueFilterSchema.optional(),
});

export type BoardQueryInput = z.infer<typeof boardQuerySchema>;
