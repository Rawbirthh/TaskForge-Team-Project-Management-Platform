import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import type { Prisma, ProjectStatus } from '../generated/prisma/client.js';
import { getActiveMembership } from './membership.service.js';
import {
  canReadProjectAccess,
  type ProjectRole,
  type WorkspaceRole,
} from '../policies/workspace.policy.js';

export interface ProjectAccessContext {
  workspaceRole: WorkspaceRole;
  projectRole: ProjectRole | null;
  isCreatorWithoutRow: boolean;
  projectStatus: ProjectStatus;
  projectKey: string;
}

/**
 * Resolves the actor's current workspace + project access from the database.
 * Shared by task and label services so authorization is identical for every
 * resource under a project. Non-readers get an opaque 404.
 */
export async function resolveProjectAccess(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
): Promise<ProjectAccessContext> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);

  const project = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { id: true, key: true, visibility: true, status: true, createdByUserId: true },
  });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const membershipRow = await prisma.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: actorUserId } },
  });
  const isCreatorWithoutRow = !membershipRow && project.createdByUserId === actorUserId;
  const hasActiveMembership =
    (!!membershipRow && membershipRow.status === 'ACTIVE') || isCreatorWithoutRow;
  const projectRole: ProjectRole | null =
    membershipRow?.status === 'ACTIVE'
      ? membershipRow.role
      : isCreatorWithoutRow
        ? 'MANAGER'
        : null;

  if (
    !canReadProjectAccess(
      workspaceMembership.role,
      project.visibility,
      hasActiveMembership,
      isCreatorWithoutRow,
    )
  ) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  return {
    workspaceRole: workspaceMembership.role,
    projectRole,
    isCreatorWithoutRow,
    projectStatus: project.status,
    projectKey: project.key,
  };
}

export function assertProjectNotArchived(access: ProjectAccessContext): void {
  if (access.projectStatus === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }
}

/**
 * Workspace-scoped project visibility predicate shared by project list/search.
 * Uses the same access rules as listProjects to avoid authorization drift.
 * Caller must have already verified active workspace membership.
 */
export async function buildAccessibleProjectsWhere(
  workspaceId: string,
  actorUserId: string,
  workspaceRole: WorkspaceRole,
): Promise<Prisma.ProjectWhereInput> {
  if (workspaceRole === 'GUEST') {
    const memberships = await prisma.projectMembership.findMany({
      where: { userId: actorUserId, status: 'ACTIVE', project: { workspaceId } },
      select: { projectId: true },
    });
    const ids = memberships.map((m) => m.projectId);
    return { id: { in: ids.length > 0 ? ids : ['__none__'] } };
  }

  if (workspaceRole === 'MEMBER') {
    const memberships = await prisma.projectMembership.findMany({
      where: { userId: actorUserId, status: 'ACTIVE', project: { workspaceId } },
      select: { projectId: true },
    });
    const ids = memberships.map((m) => m.projectId);
    const accessOr: Prisma.ProjectWhereInput[] = [{ visibility: 'WORKSPACE' }];
    if (ids.length > 0) accessOr.push({ id: { in: ids } });
    accessOr.push({
      AND: [
        { createdByUserId: actorUserId },
        { projectMemberships: { none: { userId: actorUserId, status: 'REMOVED' } } },
      ],
    });
    return { OR: accessOr };
  }

  // OWNER/ADMIN: no visibility restriction beyond workspace scope.
  return {};
}
