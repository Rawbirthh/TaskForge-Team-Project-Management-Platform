import { z } from 'zod';

const workspaceIdSchema = z.string().min(1).max(64);
const templateIdSchema = z.string().min(1).max(64);

const nameSchema = z.string().trim().min(1).max(120);
const descriptionSchema = z.string().trim().max(2000);
const keySchema = z
  .string()
  .trim()
  .min(2)
  .max(16)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, _ or -')
  .transform((value) => value.toUpperCase());

const colorSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Use a hex color like #3b82f6')
  .optional()
  .nullable();

const labelNameSchema = z.string().trim().min(1).max(40);
const statusNameSchema = z.string().trim().min(1).max(60);
const statusKeySchema = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, _ or -')
  .transform((value) => value.toUpperCase());

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date')
  .refine((value) => value >= '1000-01-01' && value <= '9999-12-31', 'Date is out of range');

const templateWorkflowStatusSchema = z.object({
  key: statusKeySchema,
  name: statusNameSchema,
  category: z.enum(['TODO', 'IN_PROGRESS', 'DONE']),
  color: colorSchema,
  position: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
});

const templateLabelSchema = z.object({
  name: labelNameSchema,
  color: colorSchema,
});

const templateChecklistItemSchema = z.object({
  text: z.string().trim().min(1).max(500),
  position: z.number().int().min(0).max(1000).optional(),
});

const templateTaskDefinitionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional().nullable(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  estimate: z.number().int().min(0).max(100).optional().nullable(),
  statusKey: statusKeySchema,
  labelNames: z.array(labelNameSchema).max(20).optional(),
  position: z.number().int().min(0).max(10000).optional(),
  checklistItems: z.array(templateChecklistItemSchema).max(50).optional(),
});

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function validateTemplateCollections(
  value: {
    workflowStatuses: z.infer<typeof templateWorkflowStatusSchema>[];
    labels?: z.infer<typeof templateLabelSchema>[] | undefined;
    taskDefinitions?: z.infer<typeof templateTaskDefinitionSchema>[] | undefined;
  },
  ctx: z.RefinementCtx,
) {
  const statusKeySet = new Set<string>();
  const statusNameSet = new Set<string>();
  let activeTodo = 0;
  let activeDone = 0;

  value.workflowStatuses.forEach((status, index) => {
    const key = status.key.toUpperCase();
    const nameKey = normalizeNameKey(status.name);
    if (statusKeySet.has(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['workflowStatuses', index, 'key'],
        message: 'Status key must be unique within template',
      });
    }
    if (statusNameSet.has(nameKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['workflowStatuses', index, 'name'],
        message: 'Status name must be unique within template',
      });
    }
    statusKeySet.add(key);
    statusNameSet.add(nameKey);
    const isActive = status.isActive ?? true;
    if (isActive && status.category === 'TODO') activeTodo++;
    if (isActive && status.category === 'DONE') activeDone++;
  });

  if (activeTodo < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['workflowStatuses'],
      message: 'Template must include at least one active TODO status',
    });
  }
  if (activeDone < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['workflowStatuses'],
      message: 'Template must include at least one active DONE status',
    });
  }

  const labelNameSet = new Set<string>();
  (value.labels ?? []).forEach((label, index) => {
    const key = normalizeNameKey(label.name);
    if (labelNameSet.has(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['labels', index, 'name'],
        message: 'Label name must be unique within template',
      });
    }
    labelNameSet.add(key);
  });

  (value.taskDefinitions ?? []).forEach((task, taskIndex) => {
    const statusKey = task.statusKey.toUpperCase();
    if (!statusKeySet.has(statusKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['taskDefinitions', taskIndex, 'statusKey'],
        message: 'Task statusKey must match a template workflow status key',
      });
    }
    const seenLabelNames = new Set<string>();
    (task.labelNames ?? []).forEach((name, labelIndex) => {
      const key = normalizeNameKey(name);
      if (!labelNameSet.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['taskDefinitions', taskIndex, 'labelNames', labelIndex],
          message: 'Task label must match a template label name',
        });
      }
      if (seenLabelNames.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['taskDefinitions', taskIndex, 'labelNames', labelIndex],
          message: 'Task label names must be unique',
        });
      }
      seenLabelNames.add(key);
    });
  });
}

export const workspaceTemplateParamSchema = z.object({
  workspaceId: workspaceIdSchema,
  templateId: templateIdSchema,
});

export const workspaceTemplateListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().min(1).max(120).optional(),
  archived: z.enum(['active', 'archived', 'all']).default('active'),
  sort: z.enum(['updatedAt', 'name', 'createdAt']).default('updatedAt'),
  direction: z.enum(['asc', 'desc']).default('desc'),
});

const templateCollectionsSchema = z.object({
  workflowStatuses: z.array(templateWorkflowStatusSchema).min(2).max(20),
  labels: z.array(templateLabelSchema).max(50).optional(),
  taskDefinitions: z.array(templateTaskDefinitionSchema).max(200).optional(),
});

export const createProjectTemplateSchema = z
  .object({
    name: nameSchema,
    description: descriptionSchema.optional().nullable(),
  })
  .merge(templateCollectionsSchema)
  .superRefine(validateTemplateCollections);

export const createTemplateFromProjectSchema = z.object({
  sourceProjectId: z.string().min(1).max(64),
  name: nameSchema,
  description: descriptionSchema.optional().nullable(),
});

export const updateProjectTemplateSchema = z
  .object({
    name: nameSchema.optional(),
    description: descriptionSchema.optional().nullable(),
    workflowStatuses: z.array(templateWorkflowStatusSchema).min(2).max(20).optional(),
    labels: z.array(templateLabelSchema).max(50).optional(),
    taskDefinitions: z.array(templateTaskDefinitionSchema).max(200).optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one template field is required',
  })
  .superRefine((value, ctx) => {
    // If any collection is present, require workflowStatuses to be present too
    // because validation needs full context and replacement semantics are used.
    const hasCollection =
      value.workflowStatuses !== undefined ||
      value.labels !== undefined ||
      value.taskDefinitions !== undefined;
    if (hasCollection && value.workflowStatuses === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['workflowStatuses'],
        message: 'workflowStatuses is required when updating template definitions',
      });
      return;
    }
    if (value.workflowStatuses !== undefined) {
      validateTemplateCollections(
        {
          workflowStatuses: value.workflowStatuses,
          labels: value.labels,
          taskDefinitions: value.taskDefinitions,
        },
        ctx,
      );
    }
  });

export const createProjectFromTemplateSchema = z
  .object({
    templateId: templateIdSchema,
    key: keySchema,
    name: nameSchema,
    description: descriptionSchema.optional().nullable(),
    visibility: z.enum(['WORKSPACE', 'PRIVATE']).default('WORKSPACE'),
    status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED']).default('ACTIVE'),
    startDate: dateOnlySchema.optional().nullable(),
    targetDate: dateOnlySchema.optional().nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.startDate && value.targetDate && value.startDate > value.targetDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetDate'],
        message: 'targetDate must be on or after startDate',
      });
    }
  });

export type WorkspaceTemplateParamInput = z.infer<typeof workspaceTemplateParamSchema>;
export type WorkspaceTemplateListQueryInput = z.infer<typeof workspaceTemplateListQuerySchema>;
export type CreateProjectTemplateInput = z.infer<typeof createProjectTemplateSchema>;
export type CreateTemplateFromProjectInput = z.infer<typeof createTemplateFromProjectSchema>;
export type UpdateProjectTemplateInput = z.infer<typeof updateProjectTemplateSchema>;
export type CreateProjectFromTemplateInput = z.infer<typeof createProjectFromTemplateSchema>;
