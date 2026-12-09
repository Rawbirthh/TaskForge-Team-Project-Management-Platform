import { z } from 'zod';
import { workspaceIdParamSchema } from './workspace.schemas.js';

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date')
  .refine((value) => value >= '1000-01-01' && value <= '9999-12-31', 'Date is out of range');

export const projectAnalyticsParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
});

export const workspaceAnalyticsParamSchema = workspaceIdParamSchema;

const rangeShape = {
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
};

function refineRange(
  value: { from?: string | undefined; to?: string | undefined },
  ctx: z.RefinementCtx,
) {
  if (value.from && value.to && value.from > value.to) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'from must be on or before to',
    });
  }
  if (value.from && value.to) {
    const from = new Date(`${value.from}T00:00:00.000Z`);
    const to = new Date(`${value.to}T00:00:00.000Z`);
    const days = Math.floor((to.getTime() - from.getTime()) / 86400000) + 1;
    if (days > 90) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Date range cannot exceed 90 days',
      });
    }
  }
}

export const analyticsRangeQuerySchema = z.object(rangeShape).superRefine(refineRange);

export const workspaceAnalyticsSummaryQuerySchema = z
  .object({
    ...rangeShape,
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    sort: z.enum(['name', 'overdue', 'activeTasks', 'completedInRange']).default('overdue'),
    direction: z.enum(['asc', 'desc']).optional(),
  })
  .superRefine(refineRange);

export type AnalyticsRangeQueryInput = z.infer<typeof analyticsRangeQuerySchema>;
export type WorkspaceAnalyticsSummaryQueryInput = z.infer<
  typeof workspaceAnalyticsSummaryQuerySchema
>;
