import { z } from 'zod';

export const workspaceIdParamSchema = z.object({
  workspaceId: z.string().cuid(),
});

export const workspaceLifecycleActionSchema = z.object({
  confirm: z.literal(true),
});

export const workspaceDeletionActionSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  workspaceSlug: z.string().min(3).max(48),
  confirm: z.literal(true),
});

export const workspaceExportListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const workspaceExportIdParamSchema = z.object({
  workspaceId: z.string().cuid(),
  exportId: z.string().cuid(),
});

export const workspaceExportDownloadQuerySchema = z.object({
  token: z.string().min(1).max(4096),
});
