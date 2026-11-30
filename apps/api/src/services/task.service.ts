import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma, type WorkflowStatusCategory } from '../generated/prisma/client.js';
import { getActiveMembership } from './membership.service.js';
import {
  canReadProjectAccess,
  canWriteTaskAccess,
  type ProjectRole,
  type WorkspaceRole,
} from '../policies/workspace.policy.js';
import type { CreateTaskInput, UpdateTaskInput } from '../schemas/task.schemas.js';

const taskSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  key: true,
  title: true,
  description: true,
  statusId: true,
  status: {
    select: { id: true, key: true, name: true, category: true, color: true },
  },
  createdBy: { select: { id: true, displayName: true } },
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface TaskRow {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  status: {
    id: string;
    key: string;
    name: string;
    category: WorkflowStatusCategory;
    color: string | null;
  };
  createdBy: { id: string; displayName: string };
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskDto {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  status: {
    id: string;
    key: string;
    name: string;
    category: WorkflowStatusCategory;
    color: string | null;
  };
  createdBy: { id: string; displayName: string };
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskResult {
  task: TaskDto;
}

interface ProjectAccessContext {
  workspaceRole: WorkspaceRole;
  projectRole: ProjectRole | null;
  isCreatorWithoutRow: boolean;
  projectStatus: string;
  projectKey: string;
}

function toDto(row: TaskRow): TaskDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    key: row.key,
    title: row.title,
    description: row.description,
    statusId: row.statusId,
    status: {
      id: row.status.id,
      key: row.status.key,
      name: row.status.name,
      category: row.status.category,
      color: row.status.color,
    },
    createdBy: { id: row.createdBy.id, displayName: row.createdBy.displayName },
    archivedAt: row.archivedAt === null ? null : row.archivedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function resolveProjectAccess(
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

function assertWriteAccess(access: ProjectAccessContext): void {
  if (!canWriteTaskAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
}

function assertProjectNotArchived(access: ProjectAccessContext): void {
  if (access.projectStatus === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }
}

async function resolveStatusId(
  db: Pick<Prisma.TransactionClient, 'projectWorkflowStatus'>,
  projectId: string,
  statusId?: string,
): Promise<string> {
  if (statusId !== undefined) {
    const candidate = await db.projectWorkflowStatus.findFirst({
      where: { id: statusId, projectId },
      select: { id: true, isActive: true },
    });
    if (!candidate) {
      throw new AppError(404, 'WORKFLOW_STATUS_NOT_FOUND', 'Workflow status not found');
    }
    if (!candidate.isActive) {
      throw new AppError(400, 'INVALID_STATUS', 'Workflow status is not active');
    }
    return candidate.id;
  }

  // F13 contract: first active TODO status by position is the task default.
  const fallback = await db.projectWorkflowStatus.findFirst({
    where: { projectId, isActive: true, category: 'TODO' },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  if (!fallback) {
    throw new AppError(
      409,
      'WORKFLOW_STATUS_MINIMUM_REQUIRED',
      'A project must retain at least one active TODO status',
    );
  }
  return fallback.id;
}

function isTaskKeyCollision(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }
  const meta = error.meta as
    | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: unknown } } } }
    | undefined;
  const index = meta?.driverAdapterError?.cause?.constraint?.index;
  if (typeof index === 'string' && index.includes('tasks_project_id_key_key')) return true;
  const target = meta?.target;
  const fields = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : [];
  return (
    fields.some((field) => field === 'key') || error.message.includes('tasks_project_id_key_key')
  );
}

async function findTask(taskId: string, projectId: string): Promise<TaskRow> {
  const row = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: taskSelect,
  });
  if (!row) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }
  return row;
}

export async function getTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  return { task: toDto(await findTask(taskId, projectId)) };
}

export async function createTask(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: CreateTaskInput,
): Promise<TaskResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const row = await prisma.$transaction(async (tx) => {
        // Serialize key allocation per project. The unique (projectId, key)
        // constraint is the backstop if a stale read ever races.
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
        const project = await tx.project.findUnique({
          where: { id: projectId },
          select: { key: true, taskCounter: true, workspaceId: true, status: true },
        });
        if (!project) {
          throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
        }
        if (project.status === 'ARCHIVED') {
          throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
        }
        const nextNumber = project.taskCounter + 1;
        await tx.project.update({
          where: { id: projectId },
          data: { taskCounter: nextNumber },
        });
        const statusId = await resolveStatusId(tx, projectId, input.statusId);
        return tx.task.create({
          data: {
            workspaceId: project.workspaceId,
            projectId,
            key: `${project.key}-${nextNumber}`,
            title: input.title,
            description: input.description?.trim() ? input.description : null,
            statusId,
            createdByUserId: actorUserId,
          },
          select: taskSelect,
        });
      });
      return { task: toDto(row) };
    } catch (error) {
      if (isTaskKeyCollision(error)) {
        if (attempt < 2) continue;
        throw new AppError(409, 'TASK_KEY_CONFLICT', 'Could not allocate a unique task key');
      }
      throw error;
    }
  }

  throw new AppError(409, 'TASK_KEY_CONFLICT', 'Could not allocate a unique task key');
}

export async function updateTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  input: UpdateTaskInput,
): Promise<TaskResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  const current = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: { id: true, archivedAt: true },
  });
  if (!current) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }
  if (current.archivedAt !== null) {
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be edited');
  }

  await prisma.$transaction(async (tx) => {
    const statusId =
      input.statusId !== undefined
        ? await resolveStatusId(tx, projectId, input.statusId)
        : undefined;
    const data: Prisma.TaskUncheckedUpdateManyInput = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.description !== undefined) {
      data.description = input.description?.trim() ? input.description : null;
    }
    if (statusId !== undefined) data.statusId = statusId;

    const result = await tx.task.updateMany({
      where: { id: taskId, projectId, archivedAt: null },
      data,
    });
    if (result.count === 0) {
      const existing = await tx.task.findFirst({
        where: { id: taskId, projectId },
        select: { id: true, archivedAt: true },
      });
      if (!existing) {
        throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
      }
      throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be edited');
    }
  });

  return { task: toDto(await findTask(taskId, projectId)) };
}

async function setArchived(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  archived: boolean,
): Promise<TaskResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  const current = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: { id: true, archivedAt: true },
  });
  if (!current) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }
  if (archived === (current.archivedAt !== null)) {
    // Idempotent: already in the requested state.
    return { task: toDto(await findTask(taskId, projectId)) };
  }

  await prisma.task.updateMany({
    where: { id: taskId, projectId, archivedAt: archived ? null : { not: null } },
    data: { archivedAt: archived ? new Date() : null },
  });

  return { task: toDto(await findTask(taskId, projectId)) };
}

export function archiveTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskResult> {
  return setArchived(workspaceId, projectId, taskId, actorUserId, true);
}

export function restoreTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskResult> {
  return setArchived(workspaceId, projectId, taskId, actorUserId, false);
}
