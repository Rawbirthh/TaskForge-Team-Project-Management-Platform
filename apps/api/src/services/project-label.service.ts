import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { canManageProjectAccess } from '../policies/workspace.policy.js';
import {
  assertProjectNotArchived,
  resolveProjectAccess,
  type ProjectAccessContext,
} from './project-access.js';
import type {
  CreateProjectLabelInput,
  ProjectLabelListQueryInput,
  UpdateProjectLabelInput,
} from '../schemas/project-label.schemas.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';

const MAX_LABELS_PER_PROJECT = 50;

export interface ProjectLabelDto {
  id: string;
  projectId: string;
  name: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectLabelListResult {
  items: ProjectLabelDto[];
  page: number;
  limit: number;
  total: number;
}

interface LabelRow {
  id: string;
  projectId: string;
  name: string;
  color: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toDto(row: LabelRow): ProjectLabelDto {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    color: row.color,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function assertCanManage(access: ProjectAccessContext): void {
  if (
    !canManageProjectAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow)
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
}

function isLabelNameCollision(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }
  const meta = error.meta as
    | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: unknown } } } }
    | undefined;
  const index = meta?.driverAdapterError?.cause?.constraint?.index;
  if (typeof index === 'string' && index.includes('project_labels_project_id_name_key')) {
    return true;
  }
  const target = meta?.target;
  const fields = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : [];
  return (
    fields.some((field) => field === 'name') ||
    error.message.includes('project_labels_project_id_name_key')
  );
}

function nameTaken(): AppError {
  return new AppError(409, 'LABEL_NAME_TAKEN', 'A label with this name already exists');
}

function labelNotFound(): AppError {
  return new AppError(404, 'LABEL_NOT_FOUND', 'Label not found');
}

function isMissingLabel(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

async function findLabel(labelId: string, projectId: string): Promise<LabelRow> {
  const row = await prisma.projectLabel.findFirst({
    where: { id: labelId, projectId },
    select: {
      id: true,
      projectId: true,
      name: true,
      color: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!row) {
    throw new AppError(404, 'LABEL_NOT_FOUND', 'Label not found');
  }
  return row;
}

export async function listProjectLabels(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: ProjectLabelListQueryInput,
): Promise<ProjectLabelListResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);

  const where: Prisma.ProjectLabelWhereInput = { projectId };
  if (query.q) {
    where.name = { contains: query.q };
  }

  const [rows, total] = await Promise.all([
    prisma.projectLabel.findMany({
      where,
      select: {
        id: true,
        projectId: true,
        name: true,
        color: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.projectLabel.count({ where }),
  ]);

  return { items: rows.map(toDto), page: query.page, limit: query.limit, total };
}

export async function createProjectLabel(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: CreateProjectLabelInput,
): Promise<ProjectLabelDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertCanManage(access);

  try {
    const row = await prisma.$transaction(async (tx) => {
      // The 50-label cap has no database constraint, so serialize creation
      // per project (the same row-lock pattern used for task keys).
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
      const count = await tx.projectLabel.count({ where: { projectId } });
      if (count >= MAX_LABELS_PER_PROJECT) {
        throw new AppError(409, 'LABEL_LIMIT_REACHED', 'This project has reached the label limit');
      }
      return tx.projectLabel.create({
        data: {
          projectId,
          name: input.name,
          color: input.color ?? null,
        },
        select: {
          id: true,
          projectId: true,
          name: true,
          color: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    });
    return toDto(row);
  } catch (error) {
    if (isLabelNameCollision(error)) throw nameTaken();
    throw error;
  }
}

export async function updateProjectLabel(
  workspaceId: string,
  projectId: string,
  labelId: string,
  actorUserId: string,
  input: UpdateProjectLabelInput,
): Promise<ProjectLabelDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertCanManage(access);

  await findLabel(labelId, projectId);

  const data: Prisma.ProjectLabelUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.color !== undefined) data.color = input.color;

  try {
    const row = await prisma.projectLabel.update({
      where: { id: labelId },
      data,
      select: {
        id: true,
        projectId: true,
        name: true,
        color: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return toDto(row);
  } catch (error) {
    if (isLabelNameCollision(error)) throw nameTaken();
    if (isMissingLabel(error)) throw labelNotFound();
    throw error;
  }
}

export async function deleteProjectLabel(
  workspaceId: string,
  projectId: string,
  labelId: string,
  actorUserId: string,
): Promise<void> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertCanManage(access);

  await findLabel(labelId, projectId);

  // Detach and delete atomically so no TaskLabel row can survive its label.
  try {
    await prisma.$transaction(async (tx) => {
      await tx.taskLabel.deleteMany({ where: { labelId, projectId } });
      await tx.projectLabel.delete({ where: { id: labelId } });
    });
  } catch (error) {
    if (isMissingLabel(error)) throw labelNotFound();
    throw error;
  }
}
