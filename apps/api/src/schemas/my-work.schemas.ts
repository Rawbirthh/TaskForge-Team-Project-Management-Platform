import { z } from 'zod';

export const myWorkScopeSchema = z.enum(['ASSIGNED', 'WATCHING', 'CREATED']);
export const myWorkViewSchema = z.enum(['ACTIVE', 'OVERDUE', 'DUE_SOON', 'COMPLETED', 'RECENT']);
export const myWorkDueSchema = z.enum(['OVERDUE', 'DUE_SOON', 'NONE']);
export const myWorkArchivedSchema = z.enum(['ACTIVE', 'ARCHIVED', 'ALL']);
export const myWorkSortSchema = z.enum([
  'dueDate',
  'updatedAt',
  'priority',
  'createdAt',
  'key',
  'project',
]);
export const myWorkDirectionSchema = z.enum(['asc', 'desc']);
export const myWorkStatusCategorySchema = z.enum(['TODO', 'IN_PROGRESS', 'DONE']);

export const myWorkTasksQuerySchema = z
  .object({
    scope: myWorkScopeSchema.default('ASSIGNED'),
    view: myWorkViewSchema.default('ACTIVE'),
    statusCategory: myWorkStatusCategorySchema.optional(),
    due: myWorkDueSchema.optional(),
    archived: myWorkArchivedSchema.default('ACTIVE'),
    projectId: z.string().min(1).max(64).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    sort: myWorkSortSchema.default('dueDate'),
    direction: myWorkDirectionSchema.default('asc'),
  })
  .superRefine((value, ctx) => {
    const effectiveDue =
      value.due ??
      (value.view === 'OVERDUE' ? 'OVERDUE' : value.view === 'DUE_SOON' ? 'DUE_SOON' : undefined);
    const effectiveStatusCategory =
      value.statusCategory ?? (value.view === 'COMPLETED' ? 'DONE' : undefined);

    if (
      (effectiveDue === 'OVERDUE' || effectiveDue === 'DUE_SOON') &&
      effectiveStatusCategory === 'DONE'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['statusCategory'],
        message: 'Overdue/due-soon filters cannot be combined with DONE status category',
      });
    }

    if (value.view === 'COMPLETED' && value.statusCategory && value.statusCategory !== 'DONE') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['statusCategory'],
        message: 'Completed view requires DONE status category',
      });
    }

    if (value.view === 'OVERDUE' && value.due && value.due !== 'OVERDUE') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['due'],
        message: 'Overdue view requires due=OVERDUE',
      });
    }

    if (value.view === 'DUE_SOON' && value.due && value.due !== 'DUE_SOON') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['due'],
        message: 'Due soon view requires due=DUE_SOON',
      });
    }
  });

export type MyWorkTasksQueryInput = z.infer<typeof myWorkTasksQuerySchema>;
