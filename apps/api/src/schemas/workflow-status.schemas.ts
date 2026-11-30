import { z } from 'zod';

export const workflowStatusParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  statusId: z.string().min(1).max(64),
});

export const workflowStatusListQuerySchema = z.object({});

const statusKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        /^[A-Z][A-Z0-9_]{0,31}$/,
        'Key must start with a letter and contain only uppercase letters, digits, and underscores',
      ),
  );

export const createWorkflowStatusSchema = z.object({
  key: statusKeySchema,
  name: z.string().trim().min(1).max(60),
  category: z.enum(['TODO', 'IN_PROGRESS', 'DONE']),
  color: z.string().trim().min(1).max(32).nullable().optional(),
});

export const updateWorkflowStatusSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    category: z.enum(['TODO', 'IN_PROGRESS', 'DONE']).optional(),
    color: z.string().trim().min(1).max(32).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one workflow status field is required',
  });

export const reorderWorkflowStatusesSchema = z.object({
  statusIds: z.array(z.string().min(1).max(64)).min(1).max(50),
});

// DELETE requests legitimately have no body when no migration target is supplied.
// Express leaves req.body undefined in that case, so normalize it to an empty object.
export const deleteWorkflowStatusSchema = z
  .object({
    migrateToStatusId: z.string().min(1).max(64).optional(),
  })
  .optional()
  .transform((value) => value ?? {});

export type WorkflowStatusParamInput = z.infer<typeof workflowStatusParamSchema>;
export type CreateWorkflowStatusInput = z.infer<typeof createWorkflowStatusSchema>;
export type UpdateWorkflowStatusInput = z.infer<typeof updateWorkflowStatusSchema>;
export type ReorderWorkflowStatusesInput = z.infer<typeof reorderWorkflowStatusesSchema>;
export type DeleteWorkflowStatusInput = z.infer<typeof deleteWorkflowStatusSchema>;
