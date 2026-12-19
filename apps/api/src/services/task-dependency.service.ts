import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { canWriteTaskAccess } from '../policies/workspace.policy.js';
import {
  assertProjectNotArchived,
  resolveProjectAccess,
  type ProjectAccessContext,
} from './project-access.js';
import { recordTaskActivity } from './task-activity.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import type {
  CreateTaskDependencyInput,
  TaskDependencyListQueryInput,
} from '../schemas/task-dependency.schemas.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

type TaskDependencyRelation = 'BLOCKED_BY' | 'BLOCKING';

interface DependencyTaskRow {
  id: string;
  key: string;
  title: string;
  archivedAt: Date | null;
  status: {
    id: string;
    key: string;
    name: string;
    category: 'TODO' | 'IN_PROGRESS' | 'DONE';
    color: string | null;
  };
  assignee: { id: string; displayName: string } | null;
}

interface DependencyRow {
  id: string;
  blockerTaskId: string;
  blockedTaskId: string;
  createdAt: Date;
  createdBy: { id: string; displayName: string };
  blockerTask: DependencyTaskRow;
  blockedTask: DependencyTaskRow;
}

const relatedTaskSelect = {
  id: true,
  key: true,
  title: true,
  archivedAt: true,
  status: { select: { id: true, key: true, name: true, category: true, color: true } },
  assignee: { select: { id: true, displayName: true } },
} satisfies Prisma.TaskSelect;

const dependencySelect = {
  id: true,
  blockerTaskId: true,
  blockedTaskId: true,
  createdAt: true,
  createdBy: { select: { id: true, displayName: true } },
  blockerTask: { select: relatedTaskSelect },
  blockedTask: { select: relatedTaskSelect },
} satisfies Prisma.TaskDependencySelect;

export type TaskDependencyDto = {
  id: string;
  relation: TaskDependencyRelation;
  relatedTask: {
    id: string;
    key: string;
    title: string;
    archivedAt: string | null;
    status: {
      id: string;
      key: string;
      name: string;
      category: 'TODO' | 'IN_PROGRESS' | 'DONE';
      color: string | null;
    };
    assignee: { id: string; displayName: string } | null;
  };
  isSatisfied: boolean;
  createdBy: { id: string; displayName: string };
  createdAt: string;
};

export type TaskDependencyListResult = {
  taskId: string;
  blockedByIncompleteCount: number;
  blockers: { items: TaskDependencyDto[]; total: number };
  blocking: { items: TaskDependencyDto[]; total: number };
};

function assertWriteAccess(access: ProjectAccessContext): void {
  if (!canWriteTaskAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to modify tasks');
  }
}

async function assertTaskInProject(
  db: DbClient,
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<{
  id: string;
  archivedAt: Date | null;
  key: string;
  title: string;
  statusCategory: 'TODO' | 'IN_PROGRESS' | 'DONE';
}> {
  const task = await db.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: {
      id: true,
      archivedAt: true,
      key: true,
      title: true,
      status: { select: { category: true } },
    },
  });
  if (!task) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }
  return {
    id: task.id,
    archivedAt: task.archivedAt,
    key: task.key,
    title: task.title,
    statusCategory: task.status.category,
  };
}

function toDto(row: DependencyRow, relation: TaskDependencyRelation): TaskDependencyDto {
  const relatedTask = relation === 'BLOCKED_BY' ? row.blockerTask : row.blockedTask;
  // Satisfied means the prerequisite (blocker task) is DONE, regardless of perspective.
  const isSatisfied = row.blockerTask.status.category === 'DONE';
  return {
    id: row.id,
    relation,
    relatedTask: {
      id: relatedTask.id,
      key: relatedTask.key,
      title: relatedTask.title,
      archivedAt: relatedTask.archivedAt ? relatedTask.archivedAt.toISOString() : null,
      status: relatedTask.status,
      assignee: relatedTask.assignee,
    },
    isSatisfied,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

async function countIncompleteBlockers(
  db: DbClient,
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<number> {
  return db.taskDependency.count({
    where: {
      workspaceId,
      projectId,
      blockedTaskId: taskId,
      blockerTask: { status: { category: { not: 'DONE' } } },
    },
  });
}

export async function getTaskDependencySummary(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<{ blockedByIncompleteCount: number; blockingCount: number }> {
  const [blockedByIncompleteCount, blockingCount] = await Promise.all([
    countIncompleteBlockers(prisma, workspaceId, projectId, taskId),
    prisma.taskDependency.count({ where: { workspaceId, projectId, blockerTaskId: taskId } }),
  ]);
  return { blockedByIncompleteCount, blockingCount };
}

export async function listTaskDependencies(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  query: TaskDependencyListQueryInput,
): Promise<TaskDependencyListResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertTaskInProject(prisma, workspaceId, projectId, taskId);

  const whereBase = { workspaceId, projectId };
  const [blockerRows, blockerTotal, blockingRows, blockingTotal, blockedByIncompleteCount] =
    await Promise.all([
      prisma.taskDependency.findMany({
        where: { ...whereBase, blockedTaskId: taskId },
        select: dependencySelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limitPerSide,
      }),
      prisma.taskDependency.count({ where: { ...whereBase, blockedTaskId: taskId } }),
      prisma.taskDependency.findMany({
        where: { ...whereBase, blockerTaskId: taskId },
        select: dependencySelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limitPerSide,
      }),
      prisma.taskDependency.count({ where: { ...whereBase, blockerTaskId: taskId } }),
      countIncompleteBlockers(prisma, workspaceId, projectId, taskId),
    ]);

  return {
    taskId,
    blockedByIncompleteCount,
    blockers: {
      items: blockerRows.map((row) => toDto(row, 'BLOCKED_BY')),
      total: blockerTotal,
    },
    blocking: {
      items: blockingRows.map((row) => toDto(row, 'BLOCKING')),
      total: blockingTotal,
    },
  };
}

async function assertNoCycle(
  tx: Prisma.TransactionClient,
  projectId: string,
  blockerTaskId: string,
  blockedTaskId: string,
): Promise<void> {
  // Adding blockerTaskId -> blockedTaskId creates a cycle if blockedTaskId can already
  // reach blockerTaskId by following existing "blocks" edges forward.
  const rows = await tx.$queryRaw<Array<{ found: number | bigint }>>`
    WITH RECURSIVE chain(task_id) AS (
      SELECT td.blocked_task_id AS task_id
      FROM task_dependencies td
      WHERE td.project_id = ${projectId}
        AND td.blocker_task_id = ${blockedTaskId}
      UNION
      SELECT td.blocked_task_id AS task_id
      FROM task_dependencies td
      INNER JOIN chain c ON td.blocker_task_id = c.task_id
      WHERE td.project_id = ${projectId}
    )
    SELECT 1 AS found FROM chain WHERE task_id = ${blockerTaskId} LIMIT 1
  `;
  if (rows.length > 0) {
    throw new AppError(409, 'TASK_DEPENDENCY_CYCLE', 'This dependency would create a cycle');
  }
}

export async function createTaskDependency(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  input: CreateTaskDependencyInput,
): Promise<{ dependency: TaskDependencyDto }> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  if (input.relatedTaskId === taskId) {
    throw new AppError(409, 'TASK_DEPENDENCY_SELF', 'A task cannot depend on itself');
  }

  const relation = input.relation;
  const blockerTaskId = relation === 'BLOCKED_BY' ? input.relatedTaskId : taskId;
  const blockedTaskId = relation === 'BLOCKED_BY' ? taskId : input.relatedTaskId;

  const created = await prisma.$transaction(async (tx) => {
    const targetTask = await assertTaskInProject(tx, workspaceId, projectId, taskId);
    if (targetTask.archivedAt) {
      throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');
    }

    const relatedTask = await tx.task.findFirst({
      where: { id: input.relatedTaskId, projectId, workspaceId },
      select: {
        id: true,
        archivedAt: true,
        key: true,
        title: true,
        status: { select: { category: true } },
      },
    });
    if (!relatedTask) {
      throw new AppError(404, 'RELATED_TASK_NOT_FOUND', 'Related task not found');
    }
    if (relatedTask.archivedAt) {
      throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be linked as dependencies');
    }

    const existing = await tx.taskDependency.findUnique({
      where: {
        blockerTaskId_blockedTaskId: { blockerTaskId, blockedTaskId },
      },
      select: { id: true, projectId: true, workspaceId: true },
    });
    if (existing) {
      if (existing.projectId !== projectId || existing.workspaceId !== workspaceId) {
        throw new AppError(409, 'TASK_DEPENDENCY_CROSS_PROJECT', 'Dependency scope mismatch');
      }
      throw new AppError(409, 'TASK_DEPENDENCY_DUPLICATE', 'This dependency already exists');
    }

    await assertNoCycle(tx, projectId, blockerTaskId, blockedTaskId);

    try {
      const row = await tx.taskDependency.create({
        data: {
          workspaceId,
          projectId,
          blockerTaskId,
          blockedTaskId,
          type: 'BLOCKS',
          createdByUserId: actorUserId,
        },
        select: dependencySelect,
      });

      const related = {
        id: relatedTask.id,
        key: relatedTask.key,
        title: relatedTask.title,
        statusCategory: relatedTask.status.category,
      };
      const target = {
        id: targetTask.id,
        key: targetTask.key,
        title: targetTask.title,
        statusCategory: targetTask.statusCategory,
      };

      await recordTaskActivity(tx, {
        workspaceId,
        projectId,
        taskId,
        actorUserId,
        eventType: 'TASK_DEPENDENCY_ADDED',
        metadata: {
          dependencyId: row.id,
          relation,
          relatedTaskId: related.id,
          relatedTaskKey: related.key,
          relatedTaskTitle: related.title,
          relatedTaskStatusCategory: related.statusCategory,
          blockerTaskId,
          blockedTaskId,
          targetTaskKey: target.key,
          targetTaskStatusCategory: target.statusCategory,
        },
      });

      return row;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(409, 'TASK_DEPENDENCY_DUPLICATE', 'This dependency already exists');
      }
      throw error;
    }
  });

  return { dependency: toDto(created, relation) };
}

export async function deleteTaskDependency(
  workspaceId: string,
  projectId: string,
  taskId: string,
  dependencyId: string,
  actorUserId: string,
): Promise<{ deleted: true; dependencyId: string }> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  await prisma.$transaction(async (tx) => {
    const targetTask = await assertTaskInProject(tx, workspaceId, projectId, taskId);
    if (targetTask.archivedAt) {
      throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');
    }

    const row = await tx.taskDependency.findFirst({
      where: {
        id: dependencyId,
        workspaceId,
        projectId,
        OR: [{ blockerTaskId: taskId }, { blockedTaskId: taskId }],
      },
      select: dependencySelect,
    });
    if (!row) {
      throw new AppError(404, 'TASK_DEPENDENCY_NOT_FOUND', 'Task dependency not found');
    }

    const relation: TaskDependencyRelation =
      row.blockedTaskId === taskId ? 'BLOCKED_BY' : 'BLOCKING';
    const relatedTask = relation === 'BLOCKED_BY' ? row.blockerTask : row.blockedTask;

    await tx.taskDependency.delete({ where: { id: dependencyId } });

    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      taskId,
      actorUserId,
      eventType: 'TASK_DEPENDENCY_REMOVED',
      metadata: {
        dependencyId,
        relation,
        relatedTaskId: relatedTask.id,
        relatedTaskKey: relatedTask.key,
        relatedTaskTitle: relatedTask.title,
        relatedTaskStatusCategory: relatedTask.status.category,
        blockerTaskId: row.blockerTaskId,
        blockedTaskId: row.blockedTaskId,
      },
    });
  });

  return { deleted: true, dependencyId };
}
