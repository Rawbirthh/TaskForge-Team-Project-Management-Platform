export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';

export const WORKSPACE_ROLES: WorkspaceRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];

const ROLE_RANK: Record<WorkspaceRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  MEMBER: 2,
  GUEST: 1,
};

export function canReadWorkspace(_role: WorkspaceRole): boolean {
  return true;
}

export function canManageMembers(role: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canInviteRole(actorRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (targetRole === 'OWNER') return false;
  if (actorRole === 'OWNER') {
    return targetRole === 'ADMIN' || targetRole === 'MEMBER' || targetRole === 'GUEST';
  }
  if (actorRole === 'ADMIN') {
    return targetRole === 'MEMBER' || targetRole === 'GUEST';
  }
  return false;
}

export function canChangeRole(
  actorRole: WorkspaceRole,
  targetCurrentRole: WorkspaceRole,
  targetNewRole: WorkspaceRole,
): boolean {
  if (targetNewRole === 'OWNER') return false;
  if (actorRole === 'OWNER') {
    // Owner can change any member's role, including demoting another owner,
    // subject to last-owner protection enforced by the caller.
    return targetNewRole === 'ADMIN' || targetNewRole === 'MEMBER' || targetNewRole === 'GUEST';
  }
  if (actorRole === 'ADMIN') {
    if (targetCurrentRole !== 'MEMBER' && targetCurrentRole !== 'GUEST') return false;
    return targetNewRole === 'MEMBER' || targetNewRole === 'GUEST';
  }
  return false;
}

export function canSuspendOrRemove(
  actorRole: WorkspaceRole,
  targetCurrentRole: WorkspaceRole,
  isSelf: boolean,
): boolean {
  if (actorRole === 'OWNER') {
    // Owner can act on anyone except the last owner is handled by caller via count check.
    return true;
  }
  if (actorRole === 'ADMIN') {
    return targetCurrentRole === 'MEMBER' || targetCurrentRole === 'GUEST';
  }
  // Members/guests may only remove themselves (leave), not suspend others.
  return isSelf && targetCurrentRole !== 'OWNER';
}

export function isLastOwnerProtected(targetRole: WorkspaceRole, activeOwnerCount: number): boolean {
  return targetRole === 'OWNER' && activeOwnerCount <= 1;
}

export function canManageWorkspaceSettings(role: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canViewWorkspaceAuditLog(role: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canChangeSlug(role: WorkspaceRole): boolean {
  return role === 'OWNER';
}

export function canTransferOwnership(role: WorkspaceRole): boolean {
  return role === 'OWNER';
}

export function canManageWorkspaceLifecycle(role: WorkspaceRole): boolean {
  return role === 'OWNER';
}

export function canRequestWorkspaceExport(role: WorkspaceRole): boolean {
  return role === 'OWNER';
}

// Feature 10: project creation/management is limited to owners and admins until
// Feature 11 introduces project-level roles.
export function canCreateProject(role: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canManageProject(role: WorkspaceRole): boolean {
  return canCreateProject(role);
}

export function canArchiveProject(role: WorkspaceRole): boolean {
  return canManageProject(role);
}

export function canRestoreProject(role: WorkspaceRole): boolean {
  return canManageProject(role);
}

export function canReadProject(
  role: WorkspaceRole,
  project: { visibility: 'WORKSPACE' | 'PRIVATE'; createdByUserId: string },
  actorUserId: string,
): boolean {
  if (project.visibility === 'WORKSPACE') return true;
  return role === 'OWNER' || role === 'ADMIN' || project.createdByUserId === actorUserId;
}

export function roleRank(role: WorkspaceRole): number {
  return ROLE_RANK[role];
}

export type ProjectRole = 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER';

export function isWorkspaceAdmin(role: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function isWorkspaceGuest(role: WorkspaceRole): boolean {
  return role === 'GUEST';
}

export function canReadProjectAccess(
  workspaceRole: WorkspaceRole,
  visibility: 'WORKSPACE' | 'PRIVATE',
  hasActiveMembership: boolean,
  isCreatorWithoutRow: boolean,
): boolean {
  if (isWorkspaceAdmin(workspaceRole)) return true;
  if (hasActiveMembership) return true;
  if (isCreatorWithoutRow) return true;
  if (visibility === 'WORKSPACE' && workspaceRole !== 'GUEST') return true;
  return false;
}

export function canManageProjectAccess(
  workspaceRole: WorkspaceRole,
  projectRole: ProjectRole | null,
  isCreatorWithoutRow: boolean,
): boolean {
  if (isWorkspaceAdmin(workspaceRole)) return true;
  if (isWorkspaceGuest(workspaceRole)) return false;
  if (isCreatorWithoutRow) return true;
  return projectRole === 'MANAGER';
}

export function canManageProjectMembersAccess(
  workspaceRole: WorkspaceRole,
  projectRole: ProjectRole | null,
  isCreatorWithoutRow: boolean,
): boolean {
  return canManageProjectAccess(workspaceRole, projectRole, isCreatorWithoutRow);
}

export function canGrantProjectRole(
  actorWorkspaceRole: WorkspaceRole,
  actorProjectRole: ProjectRole | null,
  isActorCreatorWithoutRow: boolean,
  targetWorkspaceRole: WorkspaceRole,
  requestedRole: ProjectRole,
): boolean {
  const actorIsAdmin = isWorkspaceAdmin(actorWorkspaceRole);
  const actorIsManager =
    actorIsAdmin ||
    isActorCreatorWithoutRow ||
    (actorProjectRole === 'MANAGER' && !isWorkspaceGuest(actorWorkspaceRole));

  if (!actorIsManager) return false;

  // Guest restriction: guests can never be MANAGER, and only admins may grant
  // project roles to guests at all.
  if (isWorkspaceGuest(targetWorkspaceRole)) {
    if (requestedRole === 'MANAGER') return false;
    if (!actorIsAdmin) return false;
    return true;
  }

  // Grant ceiling: only workspace admins may grant MANAGER.
  if (requestedRole === 'MANAGER' && !actorIsAdmin) return false;

  return true;
}

export function isLastProjectManagerProtected(
  activeManagerCount: number,
  actorIsWorkspaceAdmin: boolean,
): boolean {
  return !actorIsWorkspaceAdmin && activeManagerCount <= 1;
}

export function canManageWorkflowStatuses(
  workspaceRole: WorkspaceRole,
  projectRole: ProjectRole | null,
  isCreatorWithoutRow: boolean,
): boolean {
  return canManageProjectAccess(workspaceRole, projectRole, isCreatorWithoutRow);
}

// Feature 14: task writes are allowed for workspace admins/owners, project
// managers/contributors with a non-guest workspace role, and the creator
// fallback. Viewers and guests stay read-only (see spec refinement 3 / Q1).
export function canWriteTaskAccess(
  workspaceRole: WorkspaceRole,
  projectRole: ProjectRole | null,
  isCreatorWithoutRow: boolean,
): boolean {
  if (isWorkspaceAdmin(workspaceRole)) return true;
  if (isWorkspaceGuest(workspaceRole)) return false;
  if (isCreatorWithoutRow) return true;
  return projectRole === 'MANAGER' || projectRole === 'CONTRIBUTOR';
}
