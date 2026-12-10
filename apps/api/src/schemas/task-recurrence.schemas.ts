import { z } from 'zod';

const recurrenceFrequencySchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY']);
const recurrenceEndTypeSchema = z.enum(['NEVER', 'ON_DATE', 'AFTER_OCCURRENCES']);
const recurrenceStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'ENDED']);
const weekdaySchema = z.enum(['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']);
const prioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date (expected YYYY-MM-DD)');

const recurrenceBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).optional().nullable(),
    priority: prioritySchema.optional(),
    estimate: z.number().int().min(0).max(100).optional().nullable(),
    assigneeId: z.string().cuid().optional().nullable(),
    labelIds: z.array(z.string().cuid()).max(20).optional(),
    dueOffsetDays: z.number().int().min(0).max(365).optional(),
    frequency: recurrenceFrequencySchema,
    interval: z.number().int().min(1).max(365),
    daysOfWeek: z.array(weekdaySchema).min(1).max(7).optional(),
    startDate: dateOnlySchema,
    timeZone: z.string().trim().min(1).max(64).optional(),
    endType: recurrenceEndTypeSchema,
    endDate: dateOnlySchema.optional().nullable(),
    maxOccurrences: z.number().int().min(1).max(1000).optional().nullable(),
  })
  .strict();

type RecurrenceBody = z.infer<typeof recurrenceBodySchema>;

function validateSchedule(val: RecurrenceBody, ctx: z.RefinementCtx): void {
  if (val.frequency === 'WEEKLY' && (!val.daysOfWeek || val.daysOfWeek.length === 0)) {
    ctx.addIssue({
      code: 'custom',
      path: ['daysOfWeek'],
      message: 'daysOfWeek required for WEEKLY recurrence',
    });
  }
  if (val.frequency !== 'WEEKLY' && val.daysOfWeek) {
    ctx.addIssue({
      code: 'custom',
      path: ['daysOfWeek'],
      message: 'daysOfWeek only allowed for WEEKLY recurrence',
    });
  }
  if (val.endType === 'ON_DATE' && !val.endDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['endDate'],
      message: 'endDate required when endType is ON_DATE',
    });
  }
  if (val.endType === 'AFTER_OCCURRENCES' && !val.maxOccurrences) {
    ctx.addIssue({
      code: 'custom',
      path: ['maxOccurrences'],
      message: 'maxOccurrences required when endType is AFTER_OCCURRENCES',
    });
  }
  if (val.endType !== 'ON_DATE' && val.endDate != null) {
    ctx.addIssue({
      code: 'custom',
      path: ['endDate'],
      message: 'endDate only allowed when endType is ON_DATE',
    });
  }
  if (val.endType !== 'AFTER_OCCURRENCES' && val.maxOccurrences != null) {
    ctx.addIssue({
      code: 'custom',
      path: ['maxOccurrences'],
      message: 'maxOccurrences only allowed when endType is AFTER_OCCURRENCES',
    });
  }
  if (val.endDate && val.endDate < val.startDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['endDate'],
      message: 'endDate must be on or after startDate',
    });
  }
  if (val.daysOfWeek) {
    const unique = new Set(val.daysOfWeek);
    if (unique.size !== val.daysOfWeek.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['daysOfWeek'],
        message: 'daysOfWeek must not contain duplicates',
      });
    }
  }
}

export const createTaskRecurrenceSchema = recurrenceBodySchema.superRefine(validateSchedule);

export const updateTaskRecurrenceSchema = recurrenceBodySchema
  .extend({
    expectedUpdatedAt: z.string().datetime(),
  })
  .strict()
  .superRefine(validateSchedule);

export const recurrenceParamsSchema = z.object({
  workspaceId: z.string().cuid(),
  projectId: z.string().cuid(),
});

export const recurrenceItemParamsSchema = recurrenceParamsSchema.extend({
  recurrenceId: z.string().cuid(),
});

export const listRecurrencesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: recurrenceStatusSchema.optional(),
});

export type CreateTaskRecurrenceInput = z.infer<typeof createTaskRecurrenceSchema>;
export type UpdateTaskRecurrenceInput = z.infer<typeof updateTaskRecurrenceSchema>;
export type ListRecurrencesQuery = z.infer<typeof listRecurrencesQuerySchema>;
