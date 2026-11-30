import { z } from 'zod';

export const projectLabelParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  labelId: z.string().min(1).max(64),
});

export const projectLabelListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().min(1).max(100).optional(),
});

export const createProjectLabelSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.string().trim().min(1).max(32).nullable().optional(),
});

export const updateProjectLabelSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    color: z.string().trim().min(1).max(32).nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one label field is required',
  });

export type ProjectLabelParamInput = z.infer<typeof projectLabelParamSchema>;
export type ProjectLabelListQueryInput = z.infer<typeof projectLabelListQuerySchema>;
export type CreateProjectLabelInput = z.infer<typeof createProjectLabelSchema>;
export type UpdateProjectLabelInput = z.infer<typeof updateProjectLabelSchema>;
