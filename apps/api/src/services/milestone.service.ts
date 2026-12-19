import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { todayInTimeZone } from '../lib/calendar-date.js';
import {
  assertProjectNotArchived,
  resolveProjectAccess,
  type ProjectAccessContext,
} from './project-access.js';
import { canManageProjectAccess } from '../policies/workspace.policy.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import type {
  CreateMilestoneInput,
  MilestoneListQueryInput,
  UpdateMilestoneInput,
} from '../schemas/milestone.schemas.js';

const milestoneSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  name: true,
  description: true,
  targetDate: true,
  status: true,
  completedAt: true,
  archivedAt: true,
  createdBy: { select: { id: true, displayName: true } },
  createdAt: true,
  updatedAt: true,
} as const;

type MilestoneRow = Prisma.ProjectMilestoneGetPayload<{ select: typeof milestoneSelect }>;

export interface MilestoneProgressDto {
  totalTasks: number;
  completedTasks: number;
  completionPercent: number;
}

export interface MilestoneDto {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  description: string | null;
  targetDate: string | null;
  status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
  completedAt: Date | null;
  archivedAt: Date | null;
  progress: MilestoneProgressDto;
  overdue: boolean;
  createdBy: { id: string; displayName: string };
  createdAt: Date;
  updatedAt: Date;
}

export interface MilestoneListResult {
  items: MilestoneDto[];
  page: number;
  limit: number;
  total: number;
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

function isOverdue(
  targetDate: Date | null,
  status: MilestoneRow['status'],
  referenceDate: string,
): boolean {
  if (status !== 'OPEN' || targetDate === null) return false;
  const target = toDateOnly(targetDate);
  return target !== null && target < referenceDate;
}

function toProgress(totalTasks: number, completedTasks: number): MilestoneProgressDto {
  return {
    totalTasks,
    completedTasks,
    completionPercent: totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100),
  };
}

function toMilestoneDto(
  row: MilestoneRow,
  progress: MilestoneProgressDto,
  referenceDate: string,
): MilestoneDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    targetDate: toDateOnly(row.targetDate),
    status: row.status,
    completedAt: row.completedAt,
    archivedAt: row.archivedAt,
    progress,
    overdue: isOverdue(row.targetDate, row.status, referenceDate),
    createdBy: { id: row.createdBy.id, displayName: row.createdBy.displayName },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function assertCanManage(access: ProjectAccessContext): void {
  if (
    !canManageProjectAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow)
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
  assertProjectNotArchived(access);
}

async function getReferenceDate(actorUserId: string): Promise<string> {
  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  return todayInTimeZone(actor?.timeZone ?? 'UTC');
}

async function getMilestoneRowOrThrow(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
): Promise<MilestoneRow> {
  const row = await prisma.projectMilestone.findFirst({
    where: { id: milestoneId, projectId, workspaceId },
    select: milestoneSelect,
  });
  if (!row) {
    throw new AppError(404, 'MILESTONE_NOT_FOUND', 'Milestone not found');
  }
  return row;
}

async function computeProgressByMilestoneId(
  projectId: string,
  milestoneIds: string[],
): Promise<Map<string, MilestoneProgressDto>> {
  const progress = new Map<string, MilestoneProgressDto>();
  for (const id of milestoneIds) {
    progress.set(id, toProgress(0, 0));
  }
  if (milestoneIds.length === 0) return progress;

  const [totals, completed] = await Promise.all([
    prisma.task.groupBy({
      by: ['milestoneId'],
      where: { projectId, milestoneId: { in: milestoneIds } },
      _count: { _all: true },
    }),
    prisma.task.groupBy({
      by: ['milestoneId'],
      where: {
        projectId,
        milestoneId: { in: milestoneIds },
        status: { is: { category: 'DONE' } },
      },
      _count: { _all: true },
    }),
  ]);

  const totalById = new Map<string, number>();
  for (const row of totals) {
    if (row.milestoneId) totalById.set(row.milestoneId, row._count._all);
  }
  const completedById = new Map<string, number>();
  for (const row of completed) {
    if (row.milestoneId) completedById.set(row.milestoneId, row._count._all);
  }

  for (const id of milestoneIds) {
    const totalTasks = totalById.get(id) ?? 0;
    const completedTasks = completedById.get(id) ?? 0;
    progress.set(id, toProgress(totalTasks, completedTasks));
  }
  return progress;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function translateKnownError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new AppError(
      409,
      'MILESTONE_NAME_TAKEN',
      'A milestone with this name already exists in this project',
    );
  }
  throw error;
}

export async function listMilestones(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: MilestoneListQueryInput,
): Promise<MilestoneListResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  const referenceDate = await getReferenceDate(actorUserId);

  const where: Prisma.ProjectMilestoneWhereInput = {
    workspaceId,
    projectId,
    ...(query.status === 'ALL' ? {} : { status: query.status }),
    ...(query.q ? { name: { contains: escapeLikePattern(query.q) } } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.projectMilestone.count({ where }),
    prisma.projectMilestone.findMany({
      where,
      select: milestoneSelect,
      orderBy: [{ targetDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  const progressById = await computeProgressByMilestoneId(
    projectId,
    rows.map((row) => row.id),
  );

  return {
    items: rows.map((row) =>
      toMilestoneDto(row, progressById.get(row.id) ?? toProgress(0, 0), referenceDate),
    ),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function createMilestone(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: CreateMilestoneInput,
): Promise<MilestoneDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertCanManage(access);
  const referenceDate = await getReferenceDate(actorUserId);

  try {
    const row = await prisma.projectMilestone.create({
      data: {
        workspaceId,
        projectId,
        name: input.name,
        description: input.description ?? null,
        targetDate: input.targetDate ? parseDateOnly(input.targetDate) : null,
        status: 'OPEN',
        createdByUserId: actorUserId,
      },
      select: milestoneSelect,
    });
    return toMilestoneDto(row, toProgress(0, 0), referenceDate);
  } catch (error) {
    translateKnownError(error);
  }
}

export async function updateMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
  actorUserId: string,
  input: UpdateMilestoneInput,
): Promise<MilestoneDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertCanManage(access);
  await getMilestoneRowOrThrow(workspaceId, projectId, milestoneId);
  const referenceDate = await getReferenceDate(actorUserId);

  const data: Prisma.ProjectMilestoneUpdateManyMutationInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description ?? null;
  if (input.targetDate !== undefined) {
    data.targetDate = input.targetDate ? parseDateOnly(input.targetDate) : null;
  }

  try {
    const result = await prisma.projectMilestone.updateMany({
      where: { id: milestoneId, projectId, workspaceId },
      data,
    });
    if (result.count === 0) {
      throw new AppError(404, 'MILESTONE_NOT_FOUND', 'Milestone not found');
    }
    const updated = await getMilestoneRowOrThrow(workspaceId, projectId, milestoneId);
    const progressById = await computeProgressByMilestoneId(projectId, [milestoneId]);
    return toMilestoneDto(
      updated,
      progressById.get(milestoneId) ?? toProgress(0, 0),
      referenceDate,
    );
  } catch (error) {
    translateKnownError(error);
  }
}

async function transitionMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
  actorUserId: string,
  action: 'complete' | 'archive' | 'reopen',
): Promise<MilestoneDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertCanManage(access);
  const current = await getMilestoneRowOrThrow(workspaceId, projectId, milestoneId);
  const referenceDate = await getReferenceDate(actorUserId);

  let data: Prisma.ProjectMilestoneUpdateManyMutationInput;
  let where: Prisma.ProjectMilestoneWhereInput;
  if (action === 'complete') {
    if (current.status === 'COMPLETED') {
      throw new AppError(409, 'INVALID_MILESTONE_TRANSITION', 'Milestone is already completed');
    }
    if (current.status === 'ARCHIVED') {
      throw new AppError(
        409,
        'INVALID_MILESTONE_TRANSITION',
        'Archived milestones cannot be completed',
      );
    }
    data = { status: 'COMPLETED', completedAt: new Date(), archivedAt: null };
    where = { id: milestoneId, projectId, workspaceId, status: 'OPEN' };
  } else if (action === 'archive') {
    if (current.status === 'ARCHIVED') {
      throw new AppError(409, 'INVALID_MILESTONE_TRANSITION', 'Milestone is already archived');
    }
    data = { status: 'ARCHIVED', archivedAt: new Date() };
    where = { id: milestoneId, projectId, workspaceId, status: { in: ['OPEN', 'COMPLETED'] } };
  } else {
    if (current.status === 'OPEN') {
      throw new AppError(409, 'INVALID_MILESTONE_TRANSITION', 'Milestone is already open');
    }
    data = { status: 'OPEN', completedAt: null, archivedAt: null };
    where = { id: milestoneId, projectId, workspaceId, status: { in: ['COMPLETED', 'ARCHIVED'] } };
  }

  const result = await prisma.projectMilestone.updateMany({ where, data });
  if (result.count === 0) {
    // Re-read to disambiguate race vs missing
    await getMilestoneRowOrThrow(workspaceId, projectId, milestoneId);
    throw new AppError(
      409,
      'INVALID_MILESTONE_TRANSITION',
      'Milestone state changed; refresh and try again',
    );
  }

  const updated = await getMilestoneRowOrThrow(workspaceId, projectId, milestoneId);
  const progressById = await computeProgressByMilestoneId(projectId, [milestoneId]);
  return toMilestoneDto(updated, progressById.get(milestoneId) ?? toProgress(0, 0), referenceDate);
}

export async function completeMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
  actorUserId: string,
): Promise<MilestoneDto> {
  return transitionMilestone(workspaceId, projectId, milestoneId, actorUserId, 'complete');
}

export async function archiveMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
  actorUserId: string,
): Promise<MilestoneDto> {
  return transitionMilestone(workspaceId, projectId, milestoneId, actorUserId, 'archive');
}

export async function reopenMilestone(
  workspaceId: string,
  projectId: string,
  milestoneId: string,
  actorUserId: string,
): Promise<MilestoneDto> {
  return transitionMilestone(workspaceId, projectId, milestoneId, actorUserId, 'reopen');
}

/**
 * Validates milestone is assignable for a task in the same project/workspace.
 * Must be called inside the task mutation transaction.
 */
export async function assertAssignableMilestone(
  db: Prisma.TransactionClient | typeof prisma,
  workspaceId: string,
  projectId: string,
  milestoneId: string,
): Promise<void> {
  const milestone = await db.projectMilestone.findFirst({
    where: { id: milestoneId, projectId, workspaceId },
    select: { id: true, status: true },
  });
  if (!milestone) {
    throw new AppError(404, 'MILESTONE_NOT_FOUND', 'Milestone not found');
  }
  if (milestone.status !== 'OPEN') {
    throw new AppError(
      409,
      'MILESTONE_NOT_ASSIGNABLE',
      'Only open milestones can be assigned to tasks',
    );
  }
}
