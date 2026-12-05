import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma, type ProjectStatus, type ProjectVisibility } from '../generated/prisma/client.js';
import { getActiveMembership } from './membership.service.js';
import { defaultWorkflowStatuses } from './workflow-status.service.js';
import {
  canManageProject,
  canManageProjectAccess,
  canManageProjectMembersAccess,
  canReadProjectAccess,
  type ProjectRole,
} from '../policies/workspace.policy.js';
import type {
  CreateProjectInput,
  ProjectListQueryInput,
  UpdateProjectInput,
} from '../schemas/project.schemas.js';
import { todayInTimeZone } from '../lib/calendar-date.js';

const projectSelect = {
  id: true,
  workspaceId: true,
  key: true,
  name: true,
  description: true,
  visibility: true,
  status: true,
  startDate: true,
  targetDate: true,
  createdByUserId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, displayName: true } },
} as const;

interface ProjectRow {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  startDate: Date | null;
  targetDate: Date | null;
  createdByUserId: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string };
}

export interface ProjectDto {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  startDate: string | null;
  targetDate: string | null;
  createdBy: { id: string; displayName: string };
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

export interface ProjectListResult {
  items: ProjectDto[];
  page: number;
  limit: number;
  total: number;
}

export interface ProjectAccessDto {
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  projectRole: ProjectRole | null;
  canRead: boolean;
  canManageProject: boolean;
  canManageMembers: boolean;
}

export interface ProjectWithAccess {
  project: ProjectDto;
  access: ProjectAccessDto;
}

export interface ProjectMemberSummaryDto {
  activeTotal: number;
  byRole: {
    MANAGER: number;
    CONTRIBUTOR: number;
    VIEWER: number;
  };
  removedTotal: number;
}

export interface ProjectTaskSummaryDto {
  available: boolean;
  total: number;
  byStatus: Record<string, number>;
  overdue: number;
  dueSoon: number;
}

export interface ProjectOverviewDto {
  project: ProjectDto;
  access: ProjectAccessDto;
  memberSummary: ProjectMemberSummaryDto;
  taskSummary: ProjectTaskSummaryDto;
  lastUpdatedAt: Date;
}

export interface ProjectOverviewResult {
  overview: ProjectOverviewDto;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateOnly(value: Date | null): string | null {
  if (value === null) return null;
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
}

function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function toProjectDto(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    key: row.key,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    status: row.status,
    startDate: toDateOnly(row.startDate),
    targetDate: toDateOnly(row.targetDate),
    createdBy: { id: row.createdBy.id, displayName: row.createdBy.displayName },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
  };
}

function isNameCollision(error: Prisma.PrismaClientKnownRequestError): boolean {
  // Prisma 7 with a MariaDB driver adapter reports the colliding index at
  // meta.driverAdapterError.cause.constraint.index instead of meta.target.
  const meta = error.meta as
    | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: unknown } } } }
    | undefined;
  const index = meta?.driverAdapterError?.cause?.constraint?.index;
  if (typeof index === 'string') {
    return index.includes('_name_key');
  }
  const target = meta?.target;
  const fields = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : [];
  return fields.some((field) => field === 'name') || error.message.includes('_name_key');
}

function translateKnownError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    if (isNameCollision(error)) {
      throw new AppError(
        409,
        'PROJECT_NAME_TAKEN',
        'A project with this name already exists in this workspace',
      );
    }
    throw new AppError(
      409,
      'PROJECT_KEY_TAKEN',
      'A project with this key already exists in this workspace',
    );
  }
  throw error;
}

export async function getProjectRow(workspaceId: string, projectId: string): Promise<ProjectRow> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
    select: projectSelect,
  });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  return project;
}

async function resolveEmptyUpdate(
  workspaceId: string,
  projectId: string,
  conflictCode: 'PROJECT_ARCHIVED' | 'INVALID_LIFECYCLE_TRANSITION',
  message: string,
): Promise<never> {
  const existing = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  throw new AppError(409, conflictCode, message);
}

export async function createProject(
  workspaceId: string,
  actorUserId: string,
  input: CreateProjectInput,
): Promise<ProjectWithAccess> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);
  if (!canManageProject(workspaceMembership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  const data: Prisma.ProjectUncheckedCreateInput = {
    workspaceId,
    key: input.key,
    name: input.name,
    description: input.description?.trim() ? input.description.trim() : null,
    visibility: input.visibility,
    status: input.status,
    startDate: input.startDate === undefined ? null : parseDateOnly(input.startDate),
    targetDate: input.targetDate === undefined ? null : parseDateOnly(input.targetDate),
    createdByUserId: actorUserId,
  };

  let project: ProjectRow;
  try {
    project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({ data, select: projectSelect });
      await tx.projectMembership.create({
        data: {
          projectId: created.id,
          userId: actorUserId,
          role: 'MANAGER',
          status: 'ACTIVE',
        },
      });
      await tx.projectWorkflowStatus.createMany({
        data: defaultWorkflowStatuses.map((s) => ({
          projectId: created.id,
          key: s.key,
          name: s.name,
          category: s.category,
          color: s.color,
          position: s.position,
          isActive: true,
        })),
      });
      return created;
    });
  } catch (error) {
    translateKnownError(error);
  }

  const access: ProjectAccessDto = {
    workspaceRole: workspaceMembership.role,
    projectRole: 'MANAGER',
    canRead: true,
    canManageProject: true,
    canManageMembers: true,
  };
  return { project: toProjectDto(project), access };
}

export async function listProjects(
  workspaceId: string,
  actorUserId: string,
  query: ProjectListQueryInput,
): Promise<ProjectListResult> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);

  const where: Prisma.ProjectWhereInput = { workspaceId };
  if (query.status !== undefined) where.status = query.status;
  if (query.visibility !== undefined) where.visibility = query.visibility;
  if (query.q !== undefined) {
    where.OR = [{ name: { contains: query.q } }, { key: { contains: query.q } }];
  }

  if (workspaceMembership.role === 'GUEST') {
    const memberships = await prisma.projectMembership.findMany({
      where: { userId: actorUserId, status: 'ACTIVE', project: { workspaceId } },
      select: { projectId: true },
    });
    const ids = memberships.map((m) => m.projectId);
    where.id = { in: ids.length > 0 ? ids : ['__none__'] };
  } else if (workspaceMembership.role === 'MEMBER') {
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
    where.AND = [{ OR: accessOr }];
  }
  // OWNER/ADMIN: no visibility restriction.

  const [rows, total] = await Promise.all([
    prisma.project.findMany({
      where,
      select: projectSelect,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.project.count({ where }),
  ]);

  return {
    items: rows.map(toProjectDto),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getProject(
  workspaceId: string,
  actorUserId: string,
  projectId: string,
): Promise<ProjectWithAccess> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);
  const project = await getProjectRow(workspaceId, projectId);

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

  const access: ProjectAccessDto = {
    workspaceRole: workspaceMembership.role,
    projectRole,
    canRead: true,
    canManageProject: canManageProjectAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
    canManageMembers: canManageProjectMembersAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
  };
  return { project: toProjectDto(project), access };
}

export async function updateProject(
  workspaceId: string,
  actorUserId: string,
  projectId: string,
  input: UpdateProjectInput,
): Promise<ProjectWithAccess> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);
  const current = await getProjectRow(workspaceId, projectId);

  const membershipRow = await prisma.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: actorUserId } },
  });
  const isCreatorWithoutRow = !membershipRow && current.createdByUserId === actorUserId;
  const projectRole: ProjectRole | null =
    membershipRow?.status === 'ACTIVE'
      ? membershipRow.role
      : isCreatorWithoutRow
        ? 'MANAGER'
        : null;
  const hasActiveMembership =
    (!!membershipRow && membershipRow.status === 'ACTIVE') || isCreatorWithoutRow;

  if (
    !canReadProjectAccess(
      workspaceMembership.role,
      current.visibility,
      hasActiveMembership,
      isCreatorWithoutRow,
    )
  ) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  if (!canManageProjectAccess(workspaceMembership.role, projectRole, isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  if (current.status === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }

  const effectiveStart =
    input.startDate !== undefined ? input.startDate : toDateOnly(current.startDate);
  const effectiveTarget =
    input.targetDate !== undefined ? input.targetDate : toDateOnly(current.targetDate);
  if (effectiveStart !== null && effectiveTarget !== null && effectiveTarget < effectiveStart) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Target date must not precede start date', [
      {
        path: 'targetDate',
        message: 'Target date must not precede start date',
        code: 'custom',
      },
    ]);
  }

  const data: Prisma.ProjectUncheckedUpdateManyInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) {
    const description = input.description?.trim();
    data.description = description && description.length > 0 ? description : null;
  }
  if (input.visibility !== undefined) data.visibility = input.visibility;
  if (input.status !== undefined) data.status = input.status;
  if (input.startDate !== undefined) {
    data.startDate = input.startDate === null ? null : parseDateOnly(input.startDate);
  }
  if (input.targetDate !== undefined) {
    data.targetDate = input.targetDate === null ? null : parseDateOnly(input.targetDate);
  }

  try {
    const result = await prisma.project.updateMany({
      where: { id: projectId, workspaceId, status: { not: 'ARCHIVED' } },
      data,
    });
    if (result.count === 0) {
      await resolveEmptyUpdate(
        workspaceId,
        projectId,
        'PROJECT_ARCHIVED',
        'Archived projects cannot be edited',
      );
    }
  } catch (error) {
    translateKnownError(error);
  }

  const updated = await getProjectRow(workspaceId, projectId);
  const access: ProjectAccessDto = {
    workspaceRole: workspaceMembership.role,
    projectRole,
    canRead: true,
    canManageProject: true,
    canManageMembers: canManageProjectMembersAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
  };
  return { project: toProjectDto(updated), access };
}

export async function archiveProject(
  workspaceId: string,
  actorUserId: string,
  projectId: string,
): Promise<ProjectWithAccess> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);
  const current = await getProjectRow(workspaceId, projectId);

  const membershipRow = await prisma.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: actorUserId } },
  });
  const isCreatorWithoutRow = !membershipRow && current.createdByUserId === actorUserId;
  const projectRole: ProjectRole | null =
    membershipRow?.status === 'ACTIVE'
      ? membershipRow.role
      : isCreatorWithoutRow
        ? 'MANAGER'
        : null;
  const hasActiveMembership =
    (!!membershipRow && membershipRow.status === 'ACTIVE') || isCreatorWithoutRow;

  if (
    !canReadProjectAccess(
      workspaceMembership.role,
      current.visibility,
      hasActiveMembership,
      isCreatorWithoutRow,
    )
  ) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  if (!canManageProjectAccess(workspaceMembership.role, projectRole, isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  const result = await prisma.project.updateMany({
    where: { id: projectId, workspaceId, status: { not: 'ARCHIVED' } },
    data: { status: 'ARCHIVED', archivedAt: new Date() },
  });
  if (result.count === 0) {
    await resolveEmptyUpdate(
      workspaceId,
      projectId,
      'PROJECT_ARCHIVED',
      'Project is already archived',
    );
  }

  const updated = await getProjectRow(workspaceId, projectId);
  const access: ProjectAccessDto = {
    workspaceRole: workspaceMembership.role,
    projectRole,
    canRead: true,
    canManageProject: true,
    canManageMembers: canManageProjectMembersAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
  };
  return { project: toProjectDto(updated), access };
}

export async function restoreProject(
  workspaceId: string,
  actorUserId: string,
  projectId: string,
): Promise<ProjectWithAccess> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);
  const current = await getProjectRow(workspaceId, projectId);

  const membershipRow = await prisma.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: actorUserId } },
  });
  const isCreatorWithoutRow = !membershipRow && current.createdByUserId === actorUserId;
  const projectRole: ProjectRole | null =
    membershipRow?.status === 'ACTIVE'
      ? membershipRow.role
      : isCreatorWithoutRow
        ? 'MANAGER'
        : null;
  const hasActiveMembership =
    (!!membershipRow && membershipRow.status === 'ACTIVE') || isCreatorWithoutRow;

  if (
    !canReadProjectAccess(
      workspaceMembership.role,
      current.visibility,
      hasActiveMembership,
      isCreatorWithoutRow,
    )
  ) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  if (!canManageProjectAccess(workspaceMembership.role, projectRole, isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  const result = await prisma.project.updateMany({
    where: { id: projectId, workspaceId, status: 'ARCHIVED' },
    data: { status: 'ACTIVE', archivedAt: null },
  });
  if (result.count === 0) {
    await resolveEmptyUpdate(
      workspaceId,
      projectId,
      'INVALID_LIFECYCLE_TRANSITION',
      'Only archived projects can be restored',
    );
  }

  const updated = await getProjectRow(workspaceId, projectId);
  const access: ProjectAccessDto = {
    workspaceRole: workspaceMembership.role,
    projectRole,
    canRead: true,
    canManageProject: true,
    canManageMembers: canManageProjectMembersAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
  };
  return { project: toProjectDto(updated), access };
}
export async function getProjectOverview(
  workspaceId: string,
  actorUserId: string,
  projectId: string,
): Promise<ProjectOverviewResult> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);
  const project = await getProjectRow(workspaceId, projectId);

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

  const [activeGroups, removedTotal, actor] = await Promise.all([
    prisma.projectMembership.groupBy({
      by: ['role'],
      where: { projectId, status: 'ACTIVE' },
      _count: { _all: true },
    }),
    prisma.projectMembership.count({
      where: { projectId, status: 'REMOVED' },
    }),
    prisma.user.findUnique({
      where: { id: actorUserId },
      select: { timeZone: true },
    }),
  ]);

  const byRole: ProjectMemberSummaryDto['byRole'] = {
    MANAGER: 0,
    CONTRIBUTOR: 0,
    VIEWER: 0,
  };
  let activeTotal = 0;
  for (const group of activeGroups) {
    const count = group._count._all;
    byRole[group.role] = count;
    activeTotal += count;
  }

  const memberSummary: ProjectMemberSummaryDto = {
    activeTotal,
    byRole,
    removedTotal,
  };

  // R1 (Feature 16): real, bounded task counts replace the Feature 12
  // placeholder. "Today" is a calendar date in the actor's time zone, matching
  // the task list's due-date filter.
  const referenceDate = todayInTimeZone(actor?.timeZone ?? 'UTC');
  const reference = new Date(`${referenceDate}T00:00:00.000Z`);
  const dueSoonEnd = new Date(reference);
  dueSoonEnd.setUTCDate(dueSoonEnd.getUTCDate() + 7);

  const [statusGroups, statuses, overdue, dueSoon] = await Promise.all([
    prisma.task.groupBy({
      by: ['statusId'],
      where: { projectId, archivedAt: null },
      _count: { _all: true },
    }),
    prisma.projectWorkflowStatus.findMany({
      where: { projectId },
      select: { id: true, key: true },
    }),
    prisma.task.count({
      where: { projectId, archivedAt: null, dueDate: { lt: reference } },
    }),
    prisma.task.count({
      where: { projectId, archivedAt: null, dueDate: { gte: reference, lte: dueSoonEnd } },
    }),
  ]);

  const statusKeyById = new Map(statuses.map((status) => [status.id, status.key]));
  const byStatus: Record<string, number> = {};
  let taskTotal = 0;
  for (const group of statusGroups) {
    const count = group._count._all;
    taskTotal += count;
    const key = statusKeyById.get(group.statusId) ?? group.statusId;
    byStatus[key] = count;
  }

  const taskSummary: ProjectTaskSummaryDto = {
    available: true,
    total: taskTotal,
    byStatus,
    overdue,
    dueSoon,
  };

  const access: ProjectAccessDto = {
    workspaceRole: workspaceMembership.role,
    projectRole,
    canRead: true,
    canManageProject: canManageProjectAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
    canManageMembers: canManageProjectMembersAccess(
      workspaceMembership.role,
      projectRole,
      isCreatorWithoutRow,
    ),
  };

  const overview: ProjectOverviewDto = {
    project: toProjectDto(project),
    access,
    memberSummary,
    taskSummary,
    lastUpdatedAt: project.updatedAt,
  };

  return { overview };
}
