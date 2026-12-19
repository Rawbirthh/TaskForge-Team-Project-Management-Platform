import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { resolveProjectAccess } from './project-access.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import type { TaskWatcherListQueryInput } from '../schemas/task-watcher.schemas.js';

export interface TaskWatcherDto {
  userId: string;
  displayName: string;
  watchedAt: string;
}

export interface TaskWatcherListResult {
  items: TaskWatcherDto[];
  page: number;
  limit: number;
  total: number;
}

export interface TaskWatchStateResult {
  taskId: string;
  isWatching: boolean;
  watcherCount: number;
}

async function findTaskInProject(taskId: string, projectId: string, workspaceId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, projectId: true, workspaceId: true },
  });

  if (!task) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }

  return task;
}

async function getWatcherCount(taskId: string): Promise<number> {
  return prisma.taskWatcher.count({ where: { taskId } });
}

async function isUserWatching(taskId: string, userId: string): Promise<boolean> {
  const row = await prisma.taskWatcher.findUnique({
    where: { taskId_userId: { taskId, userId } },
    select: { id: true },
  });
  return row !== null;
}

async function getWatchState(taskId: string, actorUserId: string): Promise<TaskWatchStateResult> {
  const [isWatching, watcherCount] = await Promise.all([
    isUserWatching(taskId, actorUserId),
    getWatcherCount(taskId),
  ]);

  return { taskId, isWatching, watcherCount };
}

export async function getTaskWatcherSummary(taskId: string, actorUserId: string) {
  return getWatchState(taskId, actorUserId);
}

export async function listTaskWatchers(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  query: TaskWatcherListQueryInput,
): Promise<TaskWatcherListResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await findTaskInProject(taskId, projectId, workspaceId);

  const where = { workspaceId, projectId, taskId };
  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    prisma.taskWatcher.findMany({
      where,
      select: {
        userId: true,
        watchedAt: true,
        user: { select: { displayName: true } },
      },
      orderBy: [{ watchedAt: 'asc' }, { id: 'asc' }],
      skip,
      take: query.limit,
    }),
    prisma.taskWatcher.count({ where }),
  ]);

  return {
    items: items.map((row) => ({
      userId: row.userId,
      displayName: row.user.displayName,
      watchedAt: row.watchedAt.toISOString(),
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function watchTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskWatchStateResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const task = await findTaskInProject(taskId, projectId, workspaceId);

  try {
    await prisma.taskWatcher.create({
      data: {
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        taskId: task.id,
        userId: actorUserId,
      },
      select: { id: true },
    });
  } catch (error) {
    // Idempotent: unique (taskId,userId) means already watching.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002'
    ) {
      // no-op
    } else {
      throw error;
    }
  }

  return getWatchState(task.id, actorUserId);
}

export async function unwatchTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskWatchStateResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const task = await findTaskInProject(taskId, projectId, workspaceId);

  await prisma.taskWatcher.deleteMany({
    where: {
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      taskId: task.id,
      userId: actorUserId,
    },
  });

  return getWatchState(task.id, actorUserId);
}

/**
 * F28 contract helper (not used by F24 routes): returns watcher user IDs that
 * currently have read access to the task's project. Filters out revoked/inactive
 * workspace/project memberships so notification fan-out cannot leak to former members.
 * Bounded by watcher count for the task; callers should use for a single task event.
 */
export async function listEligibleTaskWatcherRecipientIds(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<string[]> {
  const watchers = await prisma.taskWatcher.findMany({
    where: { workspaceId, projectId, taskId },
    select: { userId: true },
    orderBy: [{ watchedAt: 'asc' }, { id: 'asc' }],
    take: 500,
  });

  if (watchers.length === 0) return [];

  const userIds = watchers.map((w) => w.userId);

  const [workspaceMemberships, projectMemberships, project] = await Promise.all([
    prisma.workspaceMembership.findMany({
      where: { workspaceId, userId: { in: userIds }, status: 'ACTIVE' },
      select: { userId: true, role: true },
    }),
    prisma.projectMembership.findMany({
      where: { projectId, userId: { in: userIds }, status: 'ACTIVE' },
      select: { userId: true, role: true },
    }),
    prisma.project.findUnique({
      where: { id: projectId },
      select: { visibility: true, createdByUserId: true, workspaceId: true },
    }),
  ]);

  if (!project || project.workspaceId !== workspaceId) return [];

  const wsByUser = new Map(workspaceMemberships.map((m) => [m.userId, m.role]));
  const pmByUser = new Map(projectMemberships.map((m) => [m.userId, m.role]));

  const eligible: string[] = [];
  for (const watcher of watchers) {
    const wsRole = wsByUser.get(watcher.userId);
    if (!wsRole) continue;

    const projectRole = pmByUser.get(watcher.userId) ?? null;
    const isCreatorWithoutRow = projectRole === null && project.createdByUserId === watcher.userId;

    // Mirror project-access read rule: workspace owner/admin override, or
    // active project membership, or creator-without-row for WORKSPACE-visible projects.
    const canRead =
      wsRole === 'OWNER' ||
      wsRole === 'ADMIN' ||
      projectRole !== null ||
      (isCreatorWithoutRow && project.visibility === 'WORKSPACE');

    if (canRead) eligible.push(watcher.userId);
  }

  return eligible;
}
