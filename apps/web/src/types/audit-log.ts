export type WorkspaceAuditAction =
  | 'WORKSPACE_SETTINGS_UPDATED'
  | 'WORKSPACE_OWNERSHIP_TRANSFERRED'
  | 'WORKSPACE_MEMBER_ROLE_CHANGED'
  | 'WORKSPACE_MEMBER_SUSPENDED'
  | 'WORKSPACE_MEMBER_REACTIVATED'
  | 'WORKSPACE_MEMBER_REMOVED'
  | 'WORKSPACE_INVITATION_CREATED'
  | 'WORKSPACE_INVITATION_RESENT'
  | 'WORKSPACE_INVITATION_REVOKED'
  | 'PROJECT_ACCESS_ADDED'
  | 'PROJECT_ACCESS_ROLE_CHANGED'
  | 'PROJECT_ACCESS_REMOVED'
  | 'WORKSPACE_EXPORT_REQUESTED'
  | 'WORKSPACE_ARCHIVE_REQUESTED'
  | 'WORKSPACE_DELETION_REQUESTED'
  | 'AUDIT_LOG_VIEWED';

export type WorkspaceAuditTargetType =
  | 'WORKSPACE'
  | 'WORKSPACE_MEMBERSHIP'
  | 'WORKSPACE_INVITATION'
  | 'PROJECT_MEMBERSHIP'
  | 'USER'
  | 'WORKSPACE_EXPORT'
  | 'WORKSPACE_AUDIT_LOG';

export type WorkspaceAuditLog = {
  id: string;
  workspaceId: string;
  action: WorkspaceAuditAction;
  actor: { id: string; displayName: string } | null;
  actorDisplayName: string | null;
  targetType: WorkspaceAuditTargetType;
  targetId: string | null;
  requestId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type AuditLogListResponse = {
  items: WorkspaceAuditLog[];
  page: number;
  limit: number;
  total: number;
};
