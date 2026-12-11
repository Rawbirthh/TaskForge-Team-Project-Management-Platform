import { z } from 'zod';

const workspaceAuditActionValues = [
  'WORKSPACE_SETTINGS_UPDATED',
  'WORKSPACE_OWNERSHIP_TRANSFERRED',
  'WORKSPACE_MEMBER_ROLE_CHANGED',
  'WORKSPACE_MEMBER_SUSPENDED',
  'WORKSPACE_MEMBER_REACTIVATED',
  'WORKSPACE_MEMBER_REMOVED',
  'WORKSPACE_INVITATION_CREATED',
  'WORKSPACE_INVITATION_RESENT',
  'WORKSPACE_INVITATION_REVOKED',
  'PROJECT_ACCESS_ADDED',
  'PROJECT_ACCESS_ROLE_CHANGED',
  'PROJECT_ACCESS_REMOVED',
  'WORKSPACE_EXPORT_REQUESTED',
  'WORKSPACE_ARCHIVE_REQUESTED',
  'WORKSPACE_DELETION_REQUESTED',
  'AUDIT_LOG_VIEWED',
] as const;

const workspaceAuditTargetTypeValues = [
  'WORKSPACE',
  'WORKSPACE_MEMBERSHIP',
  'WORKSPACE_INVITATION',
  'PROJECT_MEMBERSHIP',
  'USER',
  'WORKSPACE_EXPORT',
  'WORKSPACE_AUDIT_LOG',
] as const;

export const auditLogListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    action: z.enum(workspaceAuditActionValues).optional(),
    actorUserId: z.string().min(1).max(64).optional(),
    targetType: z.enum(workspaceAuditTargetTypeValues).optional(),
    targetId: z.string().min(1).max(64).optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    q: z.string().trim().max(100).optional(),
  })
  .refine((value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo, {
    message: 'dateFrom must be before or equal to dateTo',
    path: ['dateTo'],
  });

export const workspaceAuditLogParamsSchema = z.object({
  workspaceId: z.string().min(1).max(64),
});

export type AuditLogListQueryInput = z.infer<typeof auditLogListQuerySchema>;
export type WorkspaceAuditLogParams = z.infer<typeof workspaceAuditLogParamsSchema>;
