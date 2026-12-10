import { z } from 'zod';

export const taskDependencyParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  taskId: z.string().min(1).max(64),
});

export const taskDependencyDeleteParamSchema = taskDependencyParamSchema.extend({
  dependencyId: z.string().min(1).max(64),
});

export const taskDependencyListQuerySchema = z.object({
  limitPerSide: z.coerce.number().int().min(1).max(100).default(50),
});

export const createTaskDependencySchema = z.object({
  relatedTaskId: z.string().min(1).max(64),
  relation: z.enum(['BLOCKED_BY', 'BLOCKING']),
});

export type TaskDependencyParamInput = z.infer<typeof taskDependencyParamSchema>;
export type TaskDependencyDeleteParamInput = z.infer<typeof taskDependencyDeleteParamSchema>;
export type TaskDependencyListQueryInput = z.infer<typeof taskDependencyListQuerySchema>;
export type CreateTaskDependencyInput = z.infer<typeof createTaskDependencySchema>;
