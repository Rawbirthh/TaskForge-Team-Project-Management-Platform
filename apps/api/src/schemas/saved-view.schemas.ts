import { z } from 'zod';

export const savedViewSurfaceSchema = z.enum(['TASK_LIST', 'WORKSPACE_SEARCH']);

export const savedViewIdParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  viewId: z.string().min(1).max(64),
});

export const savedViewListQuerySchema = z.object({
  surface: savedViewSurfaceSchema,
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const nameSchema = z.string().trim().min(1).max(60);

const taskListSavedConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    projectId: z.string().min(1).max(64),
    q: z.string().trim().min(1).max(100).optional(),
    statusId: z.string().min(1).max(64).optional(),
    assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
    labelId: z.string().min(1).max(64).optional(),
    milestoneId: z.string().min(1).max(64).optional(),
    due: z.enum(['OVERDUE', 'UPCOMING', 'NONE']).optional(),
    archived: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).optional(),
    sort: z.enum(['createdAt', 'updatedAt', 'dueDate', 'priority', 'key']).optional(),
    direction: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

function hasAnySearchFilter(value: Record<string, unknown>): boolean {
  const keys = [
    'projectStatus',
    'projectVisibility',
    'projectId',
    'statusId',
    'statusCategory',
    'assigneeId',
    'priority',
    'labelId',
    'due',
    'taskState',
  ];
  return keys.some((key) => value[key] !== undefined);
}

const workspaceSearchSavedConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    q: z.string().trim().min(1).max(100).optional(),
    projectStatus: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED']).optional(),
    projectVisibility: z.enum(['WORKSPACE', 'PRIVATE']).optional(),
    projectSort: z.enum(['updatedAt', 'createdAt', 'name', 'key']).optional(),
    projectDirection: z.enum(['asc', 'desc']).optional(),
    projectId: z.string().min(1).max(64).optional(),
    statusId: z.string().min(1).max(64).optional(),
    statusCategory: z.enum(['TODO', 'IN_PROGRESS', 'DONE']).optional(),
    assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
    labelId: z.string().min(1).max(64).optional(),
    due: z.enum(['OVERDUE', 'UPCOMING', 'NONE']).optional(),
    taskState: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).optional(),
    taskSort: z.enum(['updatedAt', 'createdAt', 'dueDate', 'priority', 'key']).optional(),
    taskDirection: z.enum(['asc', 'desc']).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.q === undefined && !hasAnySearchFilter(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['q'],
        message: 'Provide q or at least one search filter',
      });
    }
    if (value.statusId !== undefined && value.projectId === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectId'],
        message: 'projectId is required when statusId filter is provided',
      });
    }
    if (value.labelId !== undefined && value.projectId === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectId'],
        message: 'projectId is required when labelId filter is provided',
      });
    }
  });

export const taskListSavedConfigSchemaExport = taskListSavedConfigSchema;
export const workspaceSearchSavedConfigSchemaExport = workspaceSearchSavedConfigSchema;

export const createSavedViewSchema = z.discriminatedUnion('surface', [
  z
    .object({
      surface: z.literal('TASK_LIST'),
      name: nameSchema,
      config: taskListSavedConfigSchema,
    })
    .strict(),
  z
    .object({
      surface: z.literal('WORKSPACE_SEARCH'),
      name: nameSchema,
      config: workspaceSearchSavedConfigSchema,
    })
    .strict(),
]);

export const updateSavedViewSchema = z
  .object({
    name: nameSchema.optional(),
    config: z.union([taskListSavedConfigSchema, workspaceSearchSavedConfigSchema]).optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.config !== undefined, {
    message: 'At least one field is required',
  });

export const reorderSavedViewsSchema = z
  .object({
    surface: savedViewSurfaceSchema,
    orderedViewIds: z.array(z.string().min(1).max(64)).min(1).max(50),
  })
  .strict()
  .superRefine((value, ctx) => {
    const unique = new Set(value.orderedViewIds);
    if (unique.size !== value.orderedViewIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['orderedViewIds'],
        message: 'orderedViewIds must not contain duplicates',
      });
    }
  });

export type SavedViewSurface = z.infer<typeof savedViewSurfaceSchema>;
export type CreateSavedViewInput = z.infer<typeof createSavedViewSchema>;
export type UpdateSavedViewInput = z.infer<typeof updateSavedViewSchema>;
export type SavedViewListQueryInput = z.infer<typeof savedViewListQuerySchema>;
export type ReorderSavedViewsInput = z.infer<typeof reorderSavedViewsSchema>;
export type TaskListSavedConfig = z.infer<typeof taskListSavedConfigSchema>;
export type WorkspaceSearchSavedConfig = z.infer<typeof workspaceSearchSavedConfigSchema>;
