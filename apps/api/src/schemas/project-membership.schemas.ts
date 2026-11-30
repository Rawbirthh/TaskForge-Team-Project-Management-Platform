import { z } from 'zod';

export const projectMembershipParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  membershipId: z.string().min(1).max(64),
});

export const projectMembersListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(['ACTIVE', 'REMOVED']).optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export const addProjectMemberSchema = z.object({
  userId: z.string().min(1).max(64),
  role: z.enum(['MANAGER', 'CONTRIBUTOR', 'VIEWER']).default('CONTRIBUTOR'),
});

export const updateProjectMemberSchema = z.object({
  role: z.enum(['MANAGER', 'CONTRIBUTOR', 'VIEWER']),
});

export type ProjectMembershipParamInput = z.infer<typeof projectMembershipParamSchema>;
export type ProjectMembersListQueryInput = z.infer<typeof projectMembersListQuerySchema>;
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>;
export type UpdateProjectMemberInput = z.infer<typeof updateProjectMemberSchema>;
