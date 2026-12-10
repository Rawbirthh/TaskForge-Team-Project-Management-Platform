import { z } from 'zod';

/** Strict calendar-date string. Rejects impossible dates such as 2026-02-30. */
export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date')
  // MariaDB/MySQL DATE starts at 1000-01-01; reject out-of-range years here
  // instead of surfacing a database error as a 500.
  .refine((value) => value >= '1000-01-01' && value <= '9999-12-31', 'Date is out of range');

export const taskPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export const estimateSchema = z.number().int().min(0).max(100);

const labelIdSchema = z.string().min(1).max(64);

export const labelIdsSchema = z
  .array(labelIdSchema)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate label IDs');

export const taskParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  taskId: z.string().min(1).max(64),
});

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  statusId: z.string().min(1).max(64).optional(),
  assigneeId: z.string().min(1).max(64).nullable().optional(),
  priority: taskPrioritySchema.default('MEDIUM'),
  startDate: dateOnlySchema.nullable().optional(),
  dueDate: dateOnlySchema.nullable().optional(),
  estimate: estimateSchema.nullable().optional(),
  labelIds: labelIdsSchema.optional(),
  parentTaskId: z.string().min(1).max(64).optional(),
  milestoneId: z.string().min(1).max(64).nullable().optional(),
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    statusId: z.string().min(1).max(64).optional(),
    assigneeId: z.string().min(1).max(64).nullable().optional(),
    priority: taskPrioritySchema.optional(),
    startDate: dateOnlySchema.nullable().optional(),
    dueDate: dateOnlySchema.nullable().optional(),
    estimate: estimateSchema.nullable().optional(),
    labelIds: labelIdsSchema.optional(),
    milestoneId: z.string().min(1).max(64).nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one task field is required',
  });

export const moveTaskSchema = z
  .object({
    statusId: z.string().min(1).max(64),
    beforeTaskId: z.string().min(1).max(64).nullable().optional(),
    afterTaskId: z.string().min(1).max(64).nullable().optional(),
    expectedUpdatedAt: z.string().datetime({ offset: true }),
  })
  .refine((value) => !(value.beforeTaskId != null && value.beforeTaskId === value.afterTaskId), {
    message: 'beforeTaskId and afterTaskId must be different',
    path: ['afterTaskId'],
  });

export const taskListSortSchema = z.enum(['createdAt', 'updatedAt', 'dueDate', 'priority', 'key']);
export const taskListDirectionSchema = z.enum(['asc', 'desc']);
export const taskArchivedFilterSchema = z.enum(['ACTIVE', 'ARCHIVED', 'ALL']);
export const taskDueFilterSchema = z.enum(['OVERDUE', 'UPCOMING', 'NONE']);

/**
 * Task list query. Filters are single-value for Feature 16; multi-select is
 * deferred. Zod strips unknown keys and rejects repeated filter values, which
 * keeps the server-side filter surface small and explicit.
 */
export const taskListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().min(1).max(100).optional(),
  statusId: z.string().min(1).max(64).optional(),
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: taskPrioritySchema.optional(),
  labelId: z.string().min(1).max(64).optional(),
  milestoneId: z.string().min(1).max(64).optional(),
  due: taskDueFilterSchema.optional(),
  archived: taskArchivedFilterSchema.default('ACTIVE'),
  sort: taskListSortSchema.default('updatedAt'),
  direction: taskListDirectionSchema.default('desc'),
});

export const subtaskListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  archived: taskArchivedFilterSchema.default('ACTIVE'),
});

export type TaskParamInput = z.infer<typeof taskParamSchema>;
export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;
export type TaskPriorityInput = z.infer<typeof taskPrioritySchema>;
export type TaskListQueryInput = z.infer<typeof taskListQuerySchema>;
export type TaskListSort = z.infer<typeof taskListSortSchema>;
export type TaskListDirection = z.infer<typeof taskListDirectionSchema>;
export type SubtaskListQueryInput = z.infer<typeof subtaskListQuerySchema>;
