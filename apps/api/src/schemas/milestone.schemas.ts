import { z } from 'zod';

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date')
  .refine((value) => value >= '1000-01-01' && value <= '9999-12-31', 'Date is out of range');

export const milestoneIdParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  milestoneId: z.string().min(1).max(64),
});

export const milestoneListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(['OPEN', 'COMPLETED', 'ARCHIVED', 'ALL']).default('ALL'),
  q: z.string().trim().min(1).max(120).optional(),
});

export const createMilestoneSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  targetDate: dateOnlySchema.optional().nullable(),
});

export const updateMilestoneSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).optional().nullable(),
    targetDate: dateOnlySchema.optional().nullable(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one milestone field is required',
  });

export type MilestoneIdParamInput = z.infer<typeof milestoneIdParamSchema>;
export type MilestoneListQueryInput = z.infer<typeof milestoneListQuerySchema>;
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;
