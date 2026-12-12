import { z } from 'zod';

export const MAX_CALENDAR_RANGE_DAYS = 62;
export const MAX_CALENDAR_TASK_ITEMS = 500;
export const MAX_CALENDAR_MILESTONE_ITEMS = 200;

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date')
  .refine((value) => value >= '1000-01-01' && value <= '9999-12-31', 'Date is out of range');

export const taskPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export const calendarStatusCategorySchema = z.enum(['TODO', 'IN_PROGRESS', 'DONE']);
export const calendarArchivedSchema = z.enum(['ACTIVE', 'ARCHIVED', 'ALL']);

function inclusiveDayCount(from: string, to: string): number {
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  return Math.floor((toMs - fromMs) / 86_400_000) + 1;
}

const calendarRangeBaseSchema = z.object({
  from: dateOnlySchema,
  to: dateOnlySchema,
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: taskPrioritySchema.optional(),
  statusCategory: calendarStatusCategorySchema.optional(),
  statusId: z.string().min(1).max(64).optional(),
  milestoneId: z.string().min(1).max(64).optional(),
  archived: calendarArchivedSchema.default('ACTIVE'),
});

function validateRange(value: { from: string; to: string }, ctx: z.RefinementCtx): void {
  if (value.to < value.from) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: '`to` must be on or after `from`',
    });
    return;
  }

  if (inclusiveDayCount(value.from, value.to) > MAX_CALENDAR_RANGE_DAYS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: `Date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days`,
    });
  }
}

export const projectCalendarParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
});

export const projectCalendarQuerySchema = calendarRangeBaseSchema.superRefine(validateRange);

export const workspaceCalendarParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
});

export const workspaceCalendarQuerySchema = calendarRangeBaseSchema
  .extend({
    projectId: z.string().min(1).max(64).optional(),
  })
  .superRefine(validateRange);

export type ProjectCalendarParamInput = z.infer<typeof projectCalendarParamSchema>;
export type ProjectCalendarQueryInput = z.infer<typeof projectCalendarQuerySchema>;
export type WorkspaceCalendarParamInput = z.infer<typeof workspaceCalendarParamSchema>;
export type WorkspaceCalendarQueryInput = z.infer<typeof workspaceCalendarQuerySchema>;
