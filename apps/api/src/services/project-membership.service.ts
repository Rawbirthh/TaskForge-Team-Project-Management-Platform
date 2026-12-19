import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  canGrantProjectRole,
  canManageProjectMembersAccess,
  canReadProjectAccess,
  isLastProjectManagerProtected,
} from '../policies/workspace.policy.js';
import type {
  AddProjectMemberInput,
  ProjectMembersListQueryInput,
} from '../schemas/project-membership.schemas.js';
import { recordTaskActivity } from './task-activity.service.js';
import { evictRealtimeUserFromProject } from '../realtime/realtime-eviction.js';
import { createNotificationsForRecipients } from './notification.service.js';
import { recordWorkspaceAuditEvent } from './audit-log.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';

export interface ProjectMemberDto {
  id: string;
  projectId: string;
  userId: string;
  role: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER';
  status: 'ACTIVE' | 'REMOVED';
  user: { id: string; displayName: string; email: string };
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberListResult {
  items: ProjectMemberDto[];
  page: number;
  limit: number;
  total: number;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

function toMemberDto(row: {
  id: string;
  projectId: string;
  userId: string;
  role: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; displayName: string; email: string };
}): ProjectMemberDto {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    role: row.role as 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER',
    status: row.status as 'ACTIVE' | 'REMOVED',
    user: { id: row.user.id, displayName: row.user.displayName, email: row.user.email },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function resolveAccess(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  db: Tx | typeof prisma = prisma,
) {
  const workspaceMembership = await db.workspaceMembership.findFirst({
    where: { workspaceId, userId: actorUserId, status: 'ACTIVE' },
    select: { id: true, workspaceId: true, userId: true, role: true, status: true },
  });
  if (!workspaceMembership) {
    throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
  }
  const project = await db.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { id: true, workspaceId: true, visibility: true, createdByUserId: true },
  });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  const row = await db.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: actorUserId } },
    select: { id: true, role: true, status: true },
  });
  const isCreatorWithoutRow = !row && project.createdByUserId === actorUserId;
  const hasActiveMembership = (!!row && row.status === 'ACTIVE') || isCreatorWithoutRow;
  const projectRole = row?.status === 'ACTIVE' ? row.role : isCreatorWithoutRow ? 'MANAGER' : null;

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
    project,
    membershipRow: row
      ? {
          id: row.id,
          role: row.role,
          status: row.status,
        }
      : null,
    isCreatorWithoutRow,
    projectRole,
    hasActiveMembership,
  };
}

async function assertCanManageProjectMembers(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  db: Tx | typeof prisma = prisma,
) {
  const access = await resolveAccess(workspaceId, projectId, actorUserId, db);
  if (
    !canManageProjectMembersAccess(
      access.workspaceRole,
      access.projectRole,
      access.isCreatorWithoutRow,
    )
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
  return access;
}

export async function listProjectMembers(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: ProjectMembersListQueryInput,
): Promise<ProjectMemberListResult> {
  await resolveAccess(workspaceId, projectId, actorUserId);

  const where: {
    projectId: string;
    status?: 'ACTIVE' | 'REMOVED';
    user?: { OR: Array<{ displayName?: { contains: string }; email?: { contains: string } }> };
  } = { projectId };
  if (query.status) where.status = query.status;
  if (query.q) {
    where.user = {
      OR: [{ displayName: { contains: query.q } }, { email: { contains: query.q } }],
    };
  }

  const page = query.page;
  const limit = query.limit;
  const skip = (page - 1) * limit;

  const [rows, total] = await Promise.all([
    prisma.projectMembership.findMany({
      where,
      include: { user: { select: { id: true, displayName: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.projectMembership.count({ where }),
  ]);

  return {
    items: rows.map((r) =>
      toMemberDto({
        id: r.id,
        projectId: r.projectId,
        userId: r.userId,
        role: r.role,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        user: r.user,
      }),
    ),
    page,
    limit,
    total,
  };
}

export async function addProjectMember(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: AddProjectMemberInput,
  options?: { requestId?: string | null },
): Promise<ProjectMemberDto> {
  await assertWorkspaceWritable(workspaceId);
  const result = await prisma.$transaction(async (tx) => {
    const access = await assertCanManageProjectMembers(workspaceId, projectId, actorUserId, tx);

    const targetMembership = await tx.workspaceMembership.findFirst({
      where: { workspaceId, userId: input.userId, status: 'ACTIVE' },
      select: { id: true, role: true },
    });
    if (!targetMembership) {
      throw new AppError(
        404,
        'PROJECT_MEMBER_NOT_WORKSPACE_MEMBER',
        'Project member must be an active workspace member',
      );
    }
    const targetWorkspaceRole = targetMembership.role;

    if (
      !canGrantProjectRole(
        access.workspaceRole,
        access.projectRole,
        access.isCreatorWithoutRow,
        targetWorkspaceRole,
        input.role,
      )
    ) {
      throw new AppError(403, 'INVALID_PROJECT_ROLE_GRANT', 'Forbidden');
    }

    const existing = await tx.projectMembership.findUnique({
      where: { projectId_userId: { projectId, userId: input.userId } },
    });

    if (existing && existing.status === 'ACTIVE') {
      throw new AppError(409, 'PROJECT_MEMBER_EXISTS', 'User is already a project member');
    }

    // Last-manager protection when reactivating a removed manager into a non-manager role.
    if (
      existing &&
      existing.status === 'REMOVED' &&
      existing.role === 'MANAGER' &&
      input.role !== 'MANAGER'
    ) {
      const actorIsAdmin = access.workspaceRole === 'OWNER' || access.workspaceRole === 'ADMIN';
      const activeManagers = await tx.projectMembership.count({
        where: { projectId, role: 'MANAGER', status: 'ACTIVE' },
      });
      if (isLastProjectManagerProtected(activeManagers, actorIsAdmin)) {
        throw new AppError(
          409,
          'LAST_PROJECT_MANAGER_PROTECTED',
          'Cannot modify the last project manager',
        );
      }
    }

    let row;
    if (existing) {
      row = await tx.projectMembership.update({
        where: { id: existing.id },
        data: { role: input.role, status: 'ACTIVE' },
        include: { user: { select: { id: true, displayName: true, email: true } } },
      });
    } else {
      try {
        row = await tx.projectMembership.create({
          data: {
            projectId,
            userId: input.userId,
            role: input.role,
            status: 'ACTIVE',
          },
          include: { user: { select: { id: true, displayName: true, email: true } } },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new AppError(409, 'PROJECT_MEMBER_EXISTS', 'User is already a project member');
        }
        throw error;
      }
    }

    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      actorUserId,
      eventType: 'PROJECT_MEMBER_ADDED',
      metadata: {
        targetUserId: row.userId,
        targetDisplayName: row.user.displayName,
        role: row.role,
      },
    });

    await recordWorkspaceAuditEvent(tx, {
      workspaceId,
      actorUserId,
      action: 'PROJECT_ACCESS_ADDED',
      targetType: 'PROJECT_MEMBERSHIP',
      targetId: row.id,
      requestId: options?.requestId ?? null,
      metadata: {
        projectId,
        projectMembershipId: row.id,
        targetUserId: row.userId,
        role: row.role,
      },
    });

    return {
      dto: toMemberDto({
        id: row.id,
        projectId: row.projectId,
        userId: row.userId,
        role: row.role,
        status: row.status,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        user: row.user,
      }),
      targetUserId: row.userId,
      role: row.role,
      updatedAt: row.updatedAt,
    };
  });

  if (result.targetUserId !== actorUserId) {
    const project = await prisma.project.findFirst({
      where: { id: projectId, workspaceId },
      select: { name: true },
    });
    await createNotificationsForRecipients([
      {
        recipientUserId: result.targetUserId,
        actorUserId,
        type: 'ACCESS_CHANGED',
        workspaceId,
        projectId,
        dedupeKey: `access-changed:project:${projectId}:${result.targetUserId}:ADDED:${result.updatedAt.toISOString()}`,
        payload: {
          scope: 'project',
          change: 'ADDED',
          projectName: project?.name ?? null,
          role: result.role,
        },
      },
    ]);
  }

  return result.dto;
}

export async function updateProjectMember(
  workspaceId: string,
  projectId: string,
  membershipId: string,
  actorUserId: string,
  input: { role: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' },
  options?: { requestId?: string | null },
): Promise<ProjectMemberDto> {
  await assertWorkspaceWritable(workspaceId);
  const result = await prisma.$transaction(async (tx) => {
    const access = await assertCanManageProjectMembers(workspaceId, projectId, actorUserId, tx);

    const row = await tx.projectMembership.findFirst({
      where: { id: membershipId, projectId },
      include: { user: { select: { id: true, displayName: true, email: true } } },
    });
    if (!row) {
      throw new AppError(404, 'PROJECT_MEMBER_NOT_FOUND', 'Project member not found');
    }
    if (row.status !== 'ACTIVE') {
      throw new AppError(409, 'PROJECT_MEMBER_REMOVED', 'Removed members must be re-added');
    }

    const targetWorkspaceMembership = await tx.workspaceMembership.findFirst({
      where: { workspaceId, userId: row.userId, status: 'ACTIVE' },
      select: { id: true, role: true },
    });
    if (!targetWorkspaceMembership) {
      throw new AppError(
        404,
        'PROJECT_MEMBER_NOT_WORKSPACE_MEMBER',
        'Project member must be an active workspace member',
      );
    }
    const targetWorkspaceRole = targetWorkspaceMembership.role;

    if (
      !canGrantProjectRole(
        access.workspaceRole,
        access.projectRole,
        access.isCreatorWithoutRow,
        targetWorkspaceRole,
        input.role,
      )
    ) {
      throw new AppError(403, 'INVALID_PROJECT_ROLE_GRANT', 'Forbidden');
    }

    if (row.role === 'MANAGER' && input.role !== 'MANAGER') {
      const actorIsAdmin = access.workspaceRole === 'OWNER' || access.workspaceRole === 'ADMIN';
      const activeManagers = await tx.projectMembership.count({
        where: { projectId, role: 'MANAGER', status: 'ACTIVE' },
      });
      if (isLastProjectManagerProtected(activeManagers, actorIsAdmin)) {
        throw new AppError(
          409,
          'LAST_PROJECT_MANAGER_PROTECTED',
          'Cannot modify the last project manager',
        );
      }
    }

    const updated = await tx.projectMembership.update({
      where: { id: membershipId },
      data: { role: input.role },
      include: { user: { select: { id: true, displayName: true, email: true } } },
    });

    const roleChanged = row.role !== updated.role;
    if (roleChanged) {
      await recordTaskActivity(tx, {
        workspaceId,
        projectId,
        actorUserId,
        eventType: 'PROJECT_MEMBER_ROLE_CHANGED',
        metadata: {
          targetUserId: updated.userId,
          targetDisplayName: updated.user.displayName,
          fromRole: row.role,
          toRole: updated.role,
        },
      });

      await recordWorkspaceAuditEvent(tx, {
        workspaceId,
        actorUserId,
        action: 'PROJECT_ACCESS_ROLE_CHANGED',
        targetType: 'PROJECT_MEMBERSHIP',
        targetId: updated.id,
        requestId: options?.requestId ?? null,
        metadata: {
          projectId,
          projectMembershipId: updated.id,
          targetUserId: updated.userId,
          oldRole: row.role,
          newRole: updated.role,
        },
      });
    }

    return {
      dto: toMemberDto({
        id: updated.id,
        projectId: updated.projectId,
        userId: updated.userId,
        role: updated.role,
        status: updated.status,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
        user: updated.user,
      }),
      roleChanged,
      targetUserId: updated.userId,
      role: updated.role,
      previousRole: row.role,
      updatedAt: updated.updatedAt,
    };
  });

  if (result.roleChanged && result.targetUserId !== actorUserId) {
    const project = await prisma.project.findFirst({
      where: { id: projectId, workspaceId },
      select: { name: true },
    });
    await createNotificationsForRecipients([
      {
        recipientUserId: result.targetUserId,
        actorUserId,
        type: 'ACCESS_CHANGED',
        workspaceId,
        projectId,
        dedupeKey: `access-changed:project:${projectId}:${result.targetUserId}:ROLE_CHANGED:${result.updatedAt.toISOString()}`,
        payload: {
          scope: 'project',
          change: 'ROLE_CHANGED',
          projectName: project?.name ?? null,
          role: result.role,
          previousRole: result.previousRole,
        },
      },
    ]);
  }

  return result.dto;
}

export async function removeProjectMember(
  workspaceId: string,
  projectId: string,
  membershipId: string,
  actorUserId: string,
  options?: { requestId?: string | null },
): Promise<void> {
  await assertWorkspaceWritable(workspaceId);
  const removedUserId = await prisma.$transaction(async (tx) => {
    const access = await assertCanManageProjectMembers(workspaceId, projectId, actorUserId, tx);

    const row = await tx.projectMembership.findFirst({
      where: { id: membershipId, projectId },
      select: { id: true, userId: true, role: true, status: true },
    });
    if (!row) {
      throw new AppError(404, 'PROJECT_MEMBER_NOT_FOUND', 'Project member not found');
    }

    if (row.role === 'MANAGER' && row.status === 'ACTIVE') {
      const actorIsAdmin = access.workspaceRole === 'OWNER' || access.workspaceRole === 'ADMIN';
      const activeManagers = await tx.projectMembership.count({
        where: { projectId, role: 'MANAGER', status: 'ACTIVE' },
      });
      if (isLastProjectManagerProtected(activeManagers, actorIsAdmin)) {
        throw new AppError(
          409,
          'LAST_PROJECT_MANAGER_PROTECTED',
          'Cannot modify the last project manager',
        );
      }
    }

    if (row.status === 'REMOVED') {
      return null;
    }

    const removed = await tx.projectMembership.update({
      where: { id: membershipId },
      data: { status: 'REMOVED' },
      include: { user: { select: { id: true, displayName: true } } },
    });

    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      actorUserId,
      eventType: 'PROJECT_MEMBER_REMOVED',
      metadata: {
        targetUserId: removed.userId,
        targetDisplayName: removed.user.displayName,
        role: removed.role,
      },
    });

    await recordWorkspaceAuditEvent(tx, {
      workspaceId,
      actorUserId,
      action: 'PROJECT_ACCESS_REMOVED',
      targetType: 'PROJECT_MEMBERSHIP',
      targetId: removed.id,
      requestId: options?.requestId ?? null,
      metadata: {
        projectId,
        projectMembershipId: removed.id,
        targetUserId: removed.userId,
        role: removed.role,
      },
    });

    return removed.userId;
  });

  if (removedUserId) {
    evictRealtimeUserFromProject(removedUserId, workspaceId, projectId);
    if (removedUserId !== actorUserId) {
      const project = await prisma.project.findFirst({
        where: { id: projectId, workspaceId },
        select: { name: true },
      });
      await createNotificationsForRecipients([
        {
          recipientUserId: removedUserId,
          actorUserId,
          type: 'ACCESS_CHANGED',
          workspaceId,
          projectId,
          dedupeKey: `access-changed:project:${projectId}:${removedUserId}:REMOVED:${new Date().toISOString()}`,
          payload: {
            scope: 'project',
            change: 'REMOVED',
            projectName: project?.name ?? null,
          },
        },
      ]);
    }
  }
}

export async function markProjectMembershipsRemovedForUser(
  workspaceId: string,
  userId: string,
): Promise<void> {
  await prisma.projectMembership.updateMany({
    where: { userId, status: 'ACTIVE', project: { workspaceId } },
    data: { status: 'REMOVED' },
  });
}
