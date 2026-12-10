import { z } from 'zod';

export const taskChecklistParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  taskId: z.string().min(1).max(64),
});

export const taskChecklistItemParamSchema = taskChecklistParamSchema.extend({
  itemId: z.string().min(1).max(64),
});

export const createTaskChecklistItemSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

export const updateTaskChecklistItemSchema = z
  .object({
    text: z.string().trim().min(1).max(500).optional(),
    isCompleted: z.boolean().optional(),
    position: z.number().int().min(0).max(10000).optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one checklist item field is required',
  });

export const reorderTaskChecklistItemsSchema = z
  .object({
    orderedItemIds: z.array(z.string().min(1).max(64)).min(1).max(50),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.orderedItemIds.forEach((id, index) => {
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['orderedItemIds', index],
          message: 'Checklist item IDs must be unique',
        });
      }
      seen.add(id);
    });
  });

export type TaskChecklistParamInput = z.infer<typeof taskChecklistParamSchema>;
export type TaskChecklistItemParamInput = z.infer<typeof taskChecklistItemParamSchema>;
export type CreateTaskChecklistItemInput = z.infer<typeof createTaskChecklistItemSchema>;
export type UpdateTaskChecklistItemInput = z.infer<typeof updateTaskChecklistItemSchema>;
export type ReorderTaskChecklistItemsInput = z.infer<typeof reorderTaskChecklistItemsSchema>;
