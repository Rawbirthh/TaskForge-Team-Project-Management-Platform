import type { Prisma, TaskActivityEventType } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { resolveProjectAccess } from './project-access.js';
import type { TaskActivityListQuery } from '../schemas/task-activity.schemas.js';
import type { ProjectActivityListQuery } from '../schemas/project-activity.schemas.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

export type TaskActivityMetadata =
  | { title: string; statusId: string; statusName: string; priority: string }
  | { fromTitle: string; toTitle: string }
  | { fromHasValue: boolean; toHasValue: boolean }
  | { fromStatusId: string; fromStatusName: string; toStatusId: string; toStatusName: string }
  | {
      fromAssigneeId: string | null;
      fromAssigneeName: string | null;
      toAssigneeId: string | null;
      toAssigneeName: string | null;
    }
  | { fromPriority: string; toPriority: string }
  | { fromStartDate: string | null; toStartDate: string | null }
  | { fromDueDate: string | null; toDueDate: string | null }
  | { fromEstimate: number | null; toEstimate: number | null }
  | {
      added: Array<{ id: string; name: string }>;
      removed: Array<{ id: string; name: string }>;
    }
  | { commentId: string }
  | { attachmentId: string; fileName: string; contentType: string; sizeBytes: number }
  | {
      dependencyId: string;
      relation: 'BLOCKED_BY' | 'BLOCKING';
      relatedTaskId: string;
      relatedTaskKey: string;
      relatedTaskTitle: string;
      relatedTaskStatusCategory: 'TODO' | 'IN_PROGRESS' | 'DONE';
      blockerTaskId: string;
      blockedTaskId: string;
      targetTaskKey?: string;
      targetTaskStatusCategory?: 'TODO' | 'IN_PROGRESS' | 'DONE';
    }
  | { targetUserId: string; targetDisplayName: string; role: string }
  | { targetUserId: string; targetDisplayName: string; fromRole: string; toRole: string }
  | Record<string, never>
  | null;

export interface RecordTaskActivityInput {
  workspaceId: string;
  projectId: string;
  taskId?: string | null;
  actorUserId: string;
  eventType: TaskActivityEventType;
  metadata?: TaskActivityMetadata;
}

const activitySelect = {
  id: true,
  taskId: true,
  eventType: true,
  metadata: true,
  createdAt: true,
  actor: { select: { id: true, displayName: true } },
} satisfies Prisma.TaskActivitySelect;

const projectActivitySelect = {
  id: true,
  projectId: true,
  taskId: true,
  eventType: true,
  metadata: true,
  createdAt: true,
  actor: { select: { id: true, displayName: true } },
  task: { select: { id: true, key: true, title: true } },
} satisfies Prisma.TaskActivitySelect;

export type TaskActivityDto = {
  id: string;
  taskId: string | null;
  eventType: TaskActivityEventType;
  actor: { id: string; displayName: string };
  metadata: Prisma.JsonValue | null;
  createdAt: string;
};

export type ProjectActivityDto = {
  id: string;
  projectId: string;
  taskId: string | null;
  eventType: TaskActivityEventType;
  actor: { id: string; displayName: string };
  task: { id: string; key: string; title: string } | null;
  metadata: Prisma.JsonValue | null;
  createdAt: string;
};

function toDto(
  row: Prisma.TaskActivityGetPayload<{ select: typeof activitySelect }>,
): TaskActivityDto {
  return {
    id: row.id,
    taskId: row.taskId,
    eventType: row.eventType,
    actor: row.actor,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toProjectActivityDto(
  row: Prisma.TaskActivityGetPayload<{ select: typeof projectActivitySelect }>,
): ProjectActivityDto {
  return {
    id: row.id,
    projectId: row.projectId,
    taskId: row.taskId,
    eventType: row.eventType,
    actor: row.actor,
    task: row.task ? { id: row.task.id, key: row.task.key, title: row.task.title } : null,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const PROJECT_MEMBERSHIP_EVENT_TYPES = new Set<TaskActivityEventType>([
  'PROJECT_MEMBER_ADDED',
  'PROJECT_MEMBER_ROLE_CHANGED',
  'PROJECT_MEMBER_REMOVED',
]);

export async function recordTaskActivity(
  db: DbClient,
  input: RecordTaskActivityInput,
): Promise<void> {
  if (!PROJECT_MEMBERSHIP_EVENT_TYPES.has(input.eventType) && !input.taskId) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Task activity requires a taskId');
  }

  const metadata =
    input.metadata === undefined || input.metadata === null
      ? undefined
      : (input.metadata as Prisma.InputJsonValue);

  await db.taskActivity.create({
    data: {
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      taskId: input.taskId ?? null,
      actorUserId: input.actorUserId,
      eventType: input.eventType,
      ...(metadata !== undefined ? { metadata } : {}),
    },
    select: { id: true },
  });
}

export async function recordTaskActivities(
  db: DbClient,
  inputs: RecordTaskActivityInput[],
): Promise<void> {
  if (inputs.length === 0) return;
  for (const input of inputs) {
    await recordTaskActivity(db, input);
  }
}

export async function listTaskActivity(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  query: TaskActivityListQuery,
) {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);

  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true },
  });
  if (!task) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }

  const where = { workspaceId, projectId, taskId };
  const [total, rows] = await prisma.$transaction([
    prisma.taskActivity.count({ where }),
    prisma.taskActivity.findMany({
      where,
      select: activitySelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    items: rows.map(toDto),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
  };
}

export async function listProjectActivity(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: ProjectActivityListQuery,
) {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);

  const where: Prisma.TaskActivityWhereInput = {
    workspaceId,
    projectId,
    ...(query.eventType ? { eventType: query.eventType } : {}),
    ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.taskActivity.count({ where }),
    prisma.taskActivity.findMany({
      where,
      select: projectActivitySelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    items: rows.map(toProjectActivityDto),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
  };
}
