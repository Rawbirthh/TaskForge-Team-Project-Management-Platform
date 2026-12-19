import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { getActiveMembership } from './membership.service.js';
import { canReadProjectAccess, canWriteTaskAccess } from '../policies/workspace.policy.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import type {
  CreateTaskChecklistItemInput,
  ReorderTaskChecklistItemsInput,
  UpdateTaskChecklistItemInput,
} from '../schemas/task-checklist.schemas.js';

const checklistSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  taskId: true,
  text: true,
  isCompleted: true,
  position: true,
  completedAt: true,
  completedByUserId: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface ChecklistRow {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string;
  text: string;
  isCompleted: boolean;
  position: number;
  completedAt: Date | null;
  completedByUserId: string | null;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskChecklistItemDto {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string;
  text: string;
  isCompleted: boolean;
  position: number;
  completedAt: string | null;
  completedByUserId: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskChecklistSummaryDto {
  total: number;
  completed: number;
  remaining: number;
}

export interface TaskChecklistDto {
  items: TaskChecklistItemDto[];
  summary: TaskChecklistSummaryDto;
}

function toDto(row: ChecklistRow): TaskChecklistItemDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.taskId,
    text: row.text,
    isCompleted: row.isCompleted,
    position: row.position,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    completedByUserId: row.completedByUserId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function summarize(items: ChecklistRow[]): TaskChecklistSummaryDto {
  const total = items.length;
  const completed = items.filter((item) => item.isCompleted).length;
  return { total, completed, remaining: total - completed };
}

async function resolveTaskForChecklist(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  mode: 'read' | 'write',
) {
  const membership = await getActiveMembership(workspaceId, actorUserId);

  const project = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
    select: {
      id: true,
      workspaceId: true,
      status: true,
      visibility: true,
      createdByUserId: true,
      projectMemberships: {
        where: { userId: actorUserId, status: 'ACTIVE' },
        select: { role: true },
        take: 1,
      },
    },
  });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const projectRole = project.projectMemberships[0]?.role ?? null;
  const hasActiveMembership = project.projectMemberships.length > 0;
  const isCreatorWithoutRow = project.createdByUserId === actorUserId && !hasActiveMembership;
  const canRead = canReadProjectAccess(
    membership.role,
    project.visibility,
    hasActiveMembership,
    isCreatorWithoutRow,
  );
  if (!canRead) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  const canWrite = canWriteTaskAccess(membership.role, projectRole, isCreatorWithoutRow);

  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, projectId: true, workspaceId: true, archivedAt: true },
  });
  if (!task) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }

  if (mode === 'write') {
    if (!canWrite) {
      throw new AppError(403, 'FORBIDDEN', 'Forbidden');
    }
    if (project.status === 'ARCHIVED') {
      throw new AppError(409, 'PROJECT_ARCHIVED', 'Project is archived');
    }
    if (task.archivedAt) {
      throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');
    }
  }

  return { task, project, membership, canWrite };
}

export async function listTaskChecklist(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskChecklistDto> {
  await resolveTaskForChecklist(workspaceId, projectId, taskId, actorUserId, 'read');
  const items = await prisma.taskChecklistItem.findMany({
    where: { workspaceId, projectId, taskId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: checklistSelect,
    take: 50,
  });
  return { items: items.map(toDto), summary: summarize(items) };
}

export async function createTaskChecklistItem(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  input: CreateTaskChecklistItemInput,
): Promise<TaskChecklistDto> {
  const { task } = await resolveTaskForChecklist(
    workspaceId,
    projectId,
    taskId,
    actorUserId,
    'write',
  );
  await assertWorkspaceWritable(workspaceId);

  const existingCount = await prisma.taskChecklistItem.count({
    where: { workspaceId, projectId, taskId: task.id },
  });
  if (existingCount >= 50) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Task checklist item limit reached (50)');
  }

  const last = await prisma.taskChecklistItem.findFirst({
    where: { workspaceId, projectId, taskId: task.id },
    orderBy: [{ position: 'desc' }, { id: 'desc' }],
    select: { position: true },
  });
  const position = (last?.position ?? 0) + 1024;

  await prisma.taskChecklistItem.create({
    data: {
      workspaceId,
      projectId,
      taskId: task.id,
      text: input.text.trim(),
      position,
      createdByUserId: actorUserId,
      isCompleted: false,
    },
    select: { id: true },
  });

  return listTaskChecklist(workspaceId, projectId, taskId, actorUserId);
}

export async function updateTaskChecklistItem(
  workspaceId: string,
  projectId: string,
  taskId: string,
  itemId: string,
  actorUserId: string,
  input: UpdateTaskChecklistItemInput,
): Promise<TaskChecklistDto> {
  await resolveTaskForChecklist(workspaceId, projectId, taskId, actorUserId, 'write');
  await assertWorkspaceWritable(workspaceId);

  const existing = await prisma.taskChecklistItem.findFirst({
    where: { id: itemId, workspaceId, projectId, taskId },
    select: checklistSelect,
  });
  if (!existing) {
    throw new AppError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Checklist item not found');
  }

  const data: {
    text?: string;
    isCompleted?: boolean;
    position?: number;
    completedAt?: Date | null;
    completedByUserId?: string | null;
  } = {};

  if (input.text !== undefined) data.text = input.text.trim();
  if (input.position !== undefined) data.position = input.position;
  if (input.isCompleted !== undefined) {
    data.isCompleted = input.isCompleted;
    data.completedAt = input.isCompleted ? new Date() : null;
    data.completedByUserId = input.isCompleted ? actorUserId : null;
  }

  await prisma.taskChecklistItem.update({
    where: { id: existing.id },
    data,
    select: { id: true },
  });

  return listTaskChecklist(workspaceId, projectId, taskId, actorUserId);
}

export async function reorderTaskChecklistItems(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  input: ReorderTaskChecklistItemsInput,
): Promise<TaskChecklistDto> {
  await resolveTaskForChecklist(workspaceId, projectId, taskId, actorUserId, 'write');
  await assertWorkspaceWritable(workspaceId);

  const items = await prisma.taskChecklistItem.findMany({
    where: { workspaceId, projectId, taskId },
    select: { id: true },
  });
  const existingIds = new Set(items.map((item) => item.id));
  if (items.length !== input.orderedItemIds.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'orderedItemIds must include all checklist items');
  }
  for (const id of input.orderedItemIds) {
    if (!existingIds.has(id)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'orderedItemIds contains unknown checklist item');
    }
  }

  await prisma.$transaction(async (tx) => {
    for (let index = 0; index < input.orderedItemIds.length; index++) {
      const id = input.orderedItemIds[index]!;
      await tx.taskChecklistItem.update({
        where: { id },
        data: { position: (index + 1) * 1024 },
        select: { id: true },
      });
    }
  });

  return listTaskChecklist(workspaceId, projectId, taskId, actorUserId);
}

export async function deleteTaskChecklistItem(
  workspaceId: string,
  projectId: string,
  taskId: string,
  itemId: string,
  actorUserId: string,
): Promise<TaskChecklistDto> {
  await resolveTaskForChecklist(workspaceId, projectId, taskId, actorUserId, 'write');
  await assertWorkspaceWritable(workspaceId);

  const existing = await prisma.taskChecklistItem.findFirst({
    where: { id: itemId, workspaceId, projectId, taskId },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Checklist item not found');
  }

  await prisma.taskChecklistItem.delete({ where: { id: existing.id } });
  return listTaskChecklist(workspaceId, projectId, taskId, actorUserId);
}
