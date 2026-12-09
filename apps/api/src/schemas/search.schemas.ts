import { z } from 'zod';

const searchQSchema = z.string().trim().min(1).max(100);

export const workspaceSearchScopeSchema = z.enum(['all', 'projects', 'tasks']);
export const searchTaskStateSchema = z.enum(['ACTIVE', 'ARCHIVED', 'ALL']);
export const searchStatusCategorySchema = z.enum(['TODO', 'IN_PROGRESS', 'DONE']);
export const searchDueSchema = z.enum(['OVERDUE', 'UPCOMING', 'NONE']);
export const searchSortDirectionSchema = z.enum(['asc', 'desc']);
export const projectSearchSortSchema = z.enum(['updatedAt', 'createdAt', 'name', 'key']);
export const taskSearchSortSchema = z.enum([
  'updatedAt',
  'createdAt',
  'dueDate',
  'priority',
  'key',
]);
export const searchPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

const pageSchema = z.coerce.number().int().min(1).max(1000).default(1);
const groupedLimitSchema = z.coerce.number().int().min(1).max(25).default(10);
const listLimitSchema = z.coerce.number().int().min(1).max(25).default(20);

const projectStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED']);
const projectVisibilitySchema = z.enum(['WORKSPACE', 'PRIVATE']);

function hasAnyFilter(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.some((key) => value[key] !== undefined);
}

function requireQueryOrFilter(message: string, keys: string[]) {
  return (value: Record<string, unknown>, ctx: z.RefinementCtx) => {
    if (value.q === undefined && !hasAnyFilter(value, keys)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['q'],
        message,
      });
    }
  };
}

function requireProjectScopedFilters(
  value: {
    projectId?: string | undefined;
    statusId?: string | undefined;
    labelId?: string | undefined;
  },
  ctx: z.RefinementCtx,
) {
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
}

const taskFilterShape = {
  projectId: z.string().min(1).max(64).optional(),
  statusId: z.string().min(1).max(64).optional(),
  statusCategory: searchStatusCategorySchema.optional(),
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: searchPrioritySchema.optional(),
  labelId: z.string().min(1).max(64).optional(),
  due: searchDueSchema.optional(),
  taskState: searchTaskStateSchema.optional(),
};

export const projectSearchQuerySchema = z
  .object({
    q: searchQSchema.optional(),
    page: pageSchema,
    limit: listLimitSchema,
    status: projectStatusSchema.optional(),
    visibility: projectVisibilitySchema.optional(),
    sort: projectSearchSortSchema.default('updatedAt'),
    direction: searchSortDirectionSchema.default('desc'),
  })
  .superRefine(
    requireQueryOrFilter('Provide q or at least one project filter', ['status', 'visibility']),
  );

export const taskSearchQuerySchema = z
  .object({
    q: searchQSchema.optional(),
    page: pageSchema,
    limit: listLimitSchema,
    ...taskFilterShape,
    sort: taskSearchSortSchema.default('updatedAt'),
    direction: searchSortDirectionSchema.default('desc'),
  })
  .superRefine(
    requireQueryOrFilter('Provide q or at least one task filter', [
      'projectId',
      'statusId',
      'statusCategory',
      'assigneeId',
      'priority',
      'labelId',
      'due',
      'taskState',
    ]),
  )
  .superRefine(requireProjectScopedFilters);

export const workspaceSearchQuerySchema = z
  .object({
    q: searchQSchema.optional(),
    scope: workspaceSearchScopeSchema.default('all'),
    projectPage: pageSchema,
    projectLimit: groupedLimitSchema,
    taskPage: pageSchema,
    taskLimit: groupedLimitSchema,
    projectStatus: projectStatusSchema.optional(),
    projectVisibility: projectVisibilitySchema.optional(),
    projectSort: projectSearchSortSchema.default('updatedAt'),
    projectDirection: searchSortDirectionSchema.default('desc'),
    ...taskFilterShape,
    taskSort: taskSearchSortSchema.default('updatedAt'),
    taskDirection: searchSortDirectionSchema.default('desc'),
  })
  .superRefine(
    requireQueryOrFilter('Provide q or at least one search filter', [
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
    ]),
  )
  .superRefine(requireProjectScopedFilters);

export type ProjectSearchQueryInput = z.infer<typeof projectSearchQuerySchema>;
export type TaskSearchQueryInput = z.infer<typeof taskSearchQuerySchema>;
export type WorkspaceSearchQueryInput = z.infer<typeof workspaceSearchQuerySchema>;
