import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import {
  Prisma,
  type TaskPriority,
  type WorkflowStatusCategory,
} from '../generated/prisma/client.js';
import { canWriteTaskAccess } from '../policies/workspace.policy.js';
import {
  assertProjectNotArchived,
  resolveProjectAccess,
  type ProjectAccessContext,
} from './project-access.js';
import { todayInTimeZone } from '../lib/calendar-date.js';
import type {
  CreateTaskInput,
  MoveTaskInput,
  SubtaskListQueryInput,
  TaskListQueryInput,
  TaskListSort,
  UpdateTaskInput,
} from '../schemas/task.schemas.js';
import type { BoardQueryInput } from '../schemas/board.schemas.js';
import { ensureWorkflowStatusDefaults } from './workflow-status.service.js';
import { recordTaskActivities, recordTaskActivity } from './task-activity.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import { scheduleTaskDueDateReminders } from './task-reminder.service.js';
import { assertAssignableMilestone } from './milestone.service.js';
import {
  getTaskWatcherSummary,
  listEligibleTaskWatcherRecipientIds,
} from './task-watcher.service.js';
import { getTaskDependencySummary } from './task-dependency.service.js';
import { publishTaskChanged } from '../realtime/task-realtime.publisher.js';
import { createNotificationsForRecipients } from './notification.service.js';
import type {
  TaskChangedField,
  TaskChangedKind,
  TaskChangedTaskSnapshot,
} from '../realtime/realtime.types.js';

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
  assigneeId: true,
  assignee: { select: { id: true, displayName: true } },
  priority: true,
  startDate: true,
  dueDate: true,
  estimate: true,
  labels: {
    select: { label: { select: { id: true, name: true, color: true } } },
  },
  parentTaskId: true,
  parentTask: {
    select: { id: true, key: true, title: true, archivedAt: true },
  },
  milestoneId: true,
  milestone: {
    select: { id: true, name: true, status: true, targetDate: true },
  },
  recurrenceId: true,
  recurrenceOccurrenceDate: true,
  recurrence: {
    select: { id: true, title: true, frequency: true, interval: true, status: true },
  },
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

/**
 * List projection: identical to the detail DTO minus `description`. Keeping the
 * (up to 5000-char) description column out of list responses bounds payload size.
 */
const taskListItemSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  key: true,
  title: true,
  statusId: true,
  status: {
    select: { id: true, key: true, name: true, category: true, color: true },
  },
  createdBy: { select: { id: true, displayName: true } },
  assigneeId: true,
  assignee: { select: { id: true, displayName: true } },
  priority: true,
  startDate: true,
  dueDate: true,
  estimate: true,
  labels: {
    select: { label: { select: { id: true, name: true, color: true } } },
  },
  parentTaskId: true,
  milestoneId: true,
  milestone: {
    select: { id: true, name: true, status: true, targetDate: true },
  },
  recurrenceId: true,
  recurrenceOccurrenceDate: true,
  recurrence: {
    select: { id: true, title: true, frequency: true, interval: true, status: true },
  },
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
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: TaskPriority;
  startDate: Date | null;
  dueDate: Date | null;
  estimate: number | null;
  labels: Array<{ label: { id: string; name: string; color: string | null } }>;
  parentTaskId: string | null;
  parentTask: { id: string; key: string; title: string; archivedAt: Date | null } | null;
  milestoneId: string | null;
  milestone: {
    id: string;
    name: string;
    status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
    targetDate: Date | null;
  } | null;
  recurrenceId: string | null;
  recurrenceOccurrenceDate: Date | null;
  recurrence: {
    id: string;
    title: string;
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
    interval: number;
    status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  } | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

type TaskListRow = Omit<TaskRow, 'description' | 'parentTask'>;

export interface TaskLabelDto {
  id: string;
  name: string;
  color: string | null;
}

export interface TaskParentSummaryDto {
  id: string;
  key: string;
  title: string;
  archivedAt: string | null;
}

export interface TaskMilestoneSummaryDto {
  id: string;
  name: string;
  status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
  targetDate: string | null;
}

export interface SubtaskProgressDto {
  total: number;
  completed: number;
}

export interface TaskDependencySummaryDto {
  blockedByIncompleteCount: number;
  blockingCount: number;
}

export interface TaskRecurrenceSummaryDto {
  id: string;
  title: string;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  interval: number;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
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
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  estimate: number | null;
  labels: TaskLabelDto[];
  parentTaskId: string | null;
  parent: TaskParentSummaryDto | null;
  milestoneId: string | null;
  milestone: TaskMilestoneSummaryDto | null;
  recurrenceId: string | null;
  recurrenceOccurrenceDate: string | null;
  recurrence: TaskRecurrenceSummaryDto | null;
  subtaskProgress: SubtaskProgressDto;
  dependencySummary: TaskDependencySummaryDto;
  commentCount: number;
  watcherCount: number;
  isWatching: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskResult {
  task: TaskDto;
}

/** Public list DTO: the detail DTO minus the heavy `description` field and detail-only relations. */
export type TaskListItemDto = Omit<
  TaskDto,
  | 'description'
  | 'parent'
  | 'subtaskProgress'
  | 'dependencySummary'
  | 'commentCount'
  | 'watcherCount'
  | 'isWatching'
>;

export interface TaskListResult {
  items: TaskListItemDto[];
  page: number;
  limit: number;
  total: number;
}

export interface SubtaskListResult {
  parentTaskId: string;
  progress: SubtaskProgressDto;
  items: TaskListItemDto[];
  page: number;
  limit: number;
  total: number;
}

function toDateOnly(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}

function fromDateOnly(value: string | null | undefined): Date | null {
  return value == null ? null : new Date(`${value}T00:00:00.000Z`);
}

function assertDateOrder(startDate: string | null, dueDate: string | null): void {
  if (startDate !== null && dueDate !== null && startDate > dueDate) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Start date must be on or before due date', [
      { path: 'dueDate', message: 'Due date must be on or after start date' },
    ]);
  }
}

function toBaseDto(row: TaskListRow): TaskListItemDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    key: row.key,
    title: row.title,
    statusId: row.statusId,
    status: {
      id: row.status.id,
      key: row.status.key,
      name: row.status.name,
      category: row.status.category,
      color: row.status.color,
    },
    createdBy: { id: row.createdBy.id, displayName: row.createdBy.displayName },
    assigneeId: row.assigneeId,
    assignee: row.assignee ? { id: row.assignee.id, displayName: row.assignee.displayName } : null,
    priority: row.priority,
    startDate: toDateOnly(row.startDate),
    dueDate: toDateOnly(row.dueDate),
    estimate: row.estimate,
    labels: row.labels
      .map((link) => ({
        id: link.label.id,
        name: link.label.name,
        color: link.label.color,
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    parentTaskId: row.parentTaskId,
    milestoneId: row.milestoneId,
    milestone: row.milestone
      ? {
          id: row.milestone.id,
          name: row.milestone.name,
          status: row.milestone.status,
          targetDate: toDateOnly(row.milestone.targetDate),
        }
      : null,
    recurrenceId: row.recurrenceId,
    recurrenceOccurrenceDate: toDateOnly(row.recurrenceOccurrenceDate),
    recurrence: row.recurrence
      ? {
          id: row.recurrence.id,
          title: row.recurrence.title,
          frequency: row.recurrence.frequency,
          interval: row.recurrence.interval,
          status: row.recurrence.status,
        }
      : null,
    archivedAt: row.archivedAt === null ? null : row.archivedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDto(
  row: TaskRow,
  subtaskProgress: SubtaskProgressDto,
  commentCount: number,
  watcherSummary: { watcherCount: number; isWatching: boolean },
  dependencySummary: TaskDependencySummaryDto,
): TaskDto {
  return {
    description: row.description,
    ...toBaseDto(row),
    parent: row.parentTask
      ? {
          id: row.parentTask.id,
          key: row.parentTask.key,
          title: row.parentTask.title,
          archivedAt:
            row.parentTask.archivedAt === null ? null : row.parentTask.archivedAt.toISOString(),
        }
      : null,
    subtaskProgress,
    dependencySummary,
    commentCount,
    watcherCount: watcherSummary.watcherCount,
    isWatching: watcherSummary.isWatching,
  };
}

function assertWriteAccess(access: ProjectAccessContext): void {
  if (!canWriteTaskAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
}

type Db = Pick<
  Prisma.TransactionClient,
  'workspaceMembership' | 'projectMembership' | 'project' | 'projectLabel'
>;

function invalidAssignee(): AppError {
  // Field path is generic and does not reveal which eligibility check failed.
  return new AppError(400, 'INVALID_ASSIGNEE', 'Assignee is not eligible for this project', [
    { path: 'assigneeId', message: 'Assignee is not eligible for this project' },
  ]);
}

/**
 * An assignee must currently be an active, non-guest workspace member with
 * task-write access to this project (not read-only/viewer). Evaluated for the
 * target user, never trusted from the request. Historical assignments are not
 * affected by later revocation.
 */
async function assertEligibleAssignee(
  db: Db,
  workspaceId: string,
  projectId: string,
  assigneeId: string,
): Promise<void> {
  const workspaceMembership = await db.workspaceMembership.findFirst({
    where: { workspaceId, userId: assigneeId, status: 'ACTIVE' },
    select: { role: true },
  });
  if (!workspaceMembership || workspaceMembership.role === 'GUEST') {
    throw invalidAssignee();
  }

  const project = await db.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { createdByUserId: true },
  });
  if (!project) {
    throw invalidAssignee();
  }

  const membershipRow = await db.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: assigneeId } },
    select: { status: true, role: true },
  });
  const isCreatorWithoutRow = !membershipRow && project.createdByUserId === assigneeId;
  const projectRole = membershipRow?.status === 'ACTIVE' ? membershipRow.role : null;

  if (!canWriteTaskAccess(workspaceMembership.role, projectRole, isCreatorWithoutRow)) {
    throw invalidAssignee();
  }
}

/** Validates that every supplied label ID belongs to this project. */
async function resolveLabelIds(
  db: Pick<Prisma.TransactionClient, 'projectLabel'>,
  projectId: string,
  labelIds: string[],
): Promise<string[]> {
  if (labelIds.length === 0) return [];
  const rows = await db.projectLabel.findMany({
    where: { projectId, id: { in: labelIds } },
    select: { id: true },
  });
  if (rows.length !== labelIds.length) {
    throw new AppError(400, 'INVALID_LABEL', 'One or more labels do not belong to this project', [
      { path: 'labelIds', message: 'One or more labels do not belong to this project' },
    ]);
  }
  return labelIds;
}

async function replaceTaskLabels(
  tx: Prisma.TransactionClient,
  taskId: string,
  projectId: string,
  labelIds: string[],
): Promise<void> {
  await tx.taskLabel.deleteMany({ where: { taskId, projectId } });
  if (labelIds.length > 0) {
    await tx.taskLabel.createMany({
      data: labelIds.map((labelId) => ({ taskId, labelId, projectId })),
    });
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

async function getSubtaskProgress(
  db: Pick<Prisma.TransactionClient, 'task'>,
  projectId: string,
  parentTaskId: string,
): Promise<SubtaskProgressDto> {
  const [total, completed] = await Promise.all([
    db.task.count({
      where: { projectId, parentTaskId, archivedAt: null },
    }),
    db.task.count({
      where: {
        projectId,
        parentTaskId,
        archivedAt: null,
        status: { category: 'DONE' },
      },
    }),
  ]);
  return { total, completed };
}

async function resolveParentTaskForCreate(
  tx: Prisma.TransactionClient,
  projectId: string,
  parentTaskId: string,
): Promise<void> {
  const parent = await tx.task.findFirst({
    where: { id: parentTaskId, projectId },
    select: { id: true, parentTaskId: true, archivedAt: true },
  });
  if (!parent) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Parent task not found');
  }
  if (parent.archivedAt !== null) {
    throw new AppError(
      409,
      'PARENT_TASK_ARCHIVED',
      'Archived parent tasks cannot receive subtasks',
    );
  }
  if (parent.parentTaskId !== null) {
    throw new AppError(
      400,
      'INVALID_PARENT_TASK',
      'Subtasks cannot have subtasks (one level only)',
    );
  }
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

async function getCommentCount(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<number> {
  return prisma.taskComment.count({ where: { workspaceId, projectId, taskId, deletedAt: null } });
}

const taskRealtimeSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  statusId: true,
  assigneeId: true,
  priority: true,
  dueDate: true,
  startDate: true,
  updatedAt: true,
  archivedAt: true,
  boardPosition: true,
  parentTaskId: true,
} as const;

type TaskRealtimeRow = Prisma.TaskGetPayload<{ select: typeof taskRealtimeSelect }>;

function toTaskChangedSnapshot(row: TaskRealtimeRow): TaskChangedTaskSnapshot {
  return {
    id: row.id,
    projectId: row.projectId,
    workspaceId: row.workspaceId,
    statusId: row.statusId,
    assigneeId: row.assigneeId,
    priority: row.priority,
    dueDate: toDateOnly(row.dueDate),
    startDate: toDateOnly(row.startDate),
    updatedAt: row.updatedAt.toISOString(),
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    boardPosition: row.boardPosition,
    parentTaskId: row.parentTaskId,
  };
}

async function notifyTaskMutation(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  actorUserId: string;
  kind: 'TASK_UPDATED' | 'TASK_MOVED' | 'TASK_ARCHIVED' | 'TASK_RESTORED';
  taskKey: string;
  updatedAtIso: string;
  assignmentRecipientUserId?: string | null;
}): Promise<void> {
  const inputs = [] as Parameters<typeof createNotificationsForRecipients>[0];

  if (params.assignmentRecipientUserId && params.assignmentRecipientUserId !== params.actorUserId) {
    inputs.push({
      recipientUserId: params.assignmentRecipientUserId,
      actorUserId: params.actorUserId,
      type: 'TASK_ASSIGNED',
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      taskId: params.taskId,
      dedupeKey: `task-assigned:${params.taskId}:${params.assignmentRecipientUserId}:${params.updatedAtIso}`,
      payload: { taskKey: params.taskKey, kind: params.kind },
    });
  }

  const watcherRecipientIds = await listEligibleTaskWatcherRecipientIds(
    params.workspaceId,
    params.projectId,
    params.taskId,
  );
  for (const recipientUserId of watcherRecipientIds) {
    if (recipientUserId === params.actorUserId) continue;
    // Avoid double notification when the same user is the newly assigned recipient.
    if (recipientUserId === params.assignmentRecipientUserId) continue;
    inputs.push({
      recipientUserId,
      actorUserId: params.actorUserId,
      type: 'TASK_WATCHED_UPDATE',
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      taskId: params.taskId,
      dedupeKey: `task-watched:${params.taskId}:${recipientUserId}:${params.kind}:${params.updatedAtIso}`,
      payload: { taskKey: params.taskKey, kind: params.kind },
    });
  }

  await createNotificationsForRecipients(inputs);
}

async function publishCommittedTaskChange(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  actorUserId: string;
  kind: TaskChangedKind;
  changedFields?: TaskChangedField[];
}): Promise<void> {
  const row = await prisma.task.findFirst({
    where: { id: params.taskId, projectId: params.projectId, workspaceId: params.workspaceId },
    select: taskRealtimeSelect,
  });
  if (!row) return;

  publishTaskChanged({
    v: 1,
    kind: params.kind,
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    taskId: params.taskId,
    actorUserId: params.actorUserId,
    occurredAt: new Date().toISOString(),
    task: toTaskChangedSnapshot(row),
    ...(params.changedFields && params.changedFields.length > 0
      ? { changedFields: params.changedFields }
      : {}),
  });
}

async function toTaskResult(
  taskId: string,
  projectId: string,
  actorUserId: string,
): Promise<TaskResult> {
  const task = await findTask(taskId, projectId);
  const [subtaskProgress, commentCount, watcherSummary, dependencySummary] = await Promise.all([
    getSubtaskProgress(prisma, projectId, taskId),
    getCommentCount(task.workspaceId, projectId, taskId),
    getTaskWatcherSummary(task.id, actorUserId),
    getTaskDependencySummary(task.workspaceId, projectId, taskId),
  ]);
  return { task: toDto(task, subtaskProgress, commentCount, watcherSummary, dependencySummary) };
}

export async function getTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
): Promise<TaskResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  return toTaskResult(taskId, projectId, actorUserId);
}

export async function createTask(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: CreateTaskInput,
): Promise<TaskResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);
  assertDateOrder(input.startDate ?? null, input.dueDate ?? null);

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

        const assigneeId = input.assigneeId ?? null;
        if (assigneeId !== null) {
          await assertEligibleAssignee(tx, project.workspaceId, projectId, assigneeId);
        }
        const labelIds =
          input.labelIds === undefined ? [] : await resolveLabelIds(tx, projectId, input.labelIds);

        if (input.parentTaskId) {
          await resolveParentTaskForCreate(tx, projectId, input.parentTaskId);
        }

        const milestoneId = input.milestoneId ?? null;
        if (milestoneId) {
          await assertAssignableMilestone(tx, project.workspaceId, projectId, milestoneId);
        }

        await tx.$queryRaw`SELECT id FROM project_workflow_statuses WHERE id = ${statusId} AND project_id = ${projectId} FOR UPDATE`;
        const boardPosition = await getTopBoardPosition(tx, projectId, statusId);

        const created = await tx.task.create({
          data: {
            workspaceId: project.workspaceId,
            projectId,
            key: `${project.key}-${nextNumber}`,
            title: input.title,
            description: input.description?.trim() ? input.description : null,
            statusId,
            assigneeId,
            priority: input.priority,
            startDate: fromDateOnly(input.startDate),
            dueDate: fromDateOnly(input.dueDate),
            estimate: input.estimate ?? null,
            boardPosition,
            parentTaskId: input.parentTaskId ?? null,
            milestoneId,
            createdByUserId: actorUserId,
          },
          select: taskSelect,
        });
        if (labelIds.length > 0) {
          await tx.taskLabel.createMany({
            data: labelIds.map((labelId) => ({ taskId: created.id, labelId, projectId })),
          });
        }
        // Re-read so the DTO includes the freshly inserted label links.
        const row = await tx.task.findUniqueOrThrow({
          where: { id: created.id },
          select: taskSelect,
        });

        await recordTaskActivity(tx, {
          workspaceId: row.workspaceId,
          projectId: row.projectId,
          taskId: row.id,
          actorUserId,
          eventType: 'TASK_CREATED',
          metadata: {
            title: row.title,
            statusId: row.status.id,
            statusName: row.status.name,
            priority: row.priority,
          },
        });

        await scheduleTaskDueDateReminders(row.id, tx);

        return row;
      });

      await publishCommittedTaskChange({
        workspaceId,
        projectId,
        taskId: row.id,
        actorUserId,
        kind: 'TASK_CREATED',
      });

      if (row.assigneeId && row.assigneeId !== actorUserId) {
        await createNotificationsForRecipients([
          {
            recipientUserId: row.assigneeId,
            actorUserId,
            type: 'TASK_ASSIGNED',
            workspaceId,
            projectId,
            taskId: row.id,
            dedupeKey: `task-assigned:${row.id}:${row.assigneeId}:${row.updatedAt.toISOString()}`,
            payload: {
              taskKey: row.key,
            },
          },
        ]);
      }

      return {
        task: toDto(
          row,
          { total: 0, completed: 0 },
          0,
          { watcherCount: 0, isWatching: false },
          { blockedByIncompleteCount: 0, blockingCount: 0 },
        ),
      };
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
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  const current = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: {
      id: true,
      workspaceId: true,
      archivedAt: true,
      title: true,
      description: true,
      assigneeId: true,
      assignee: { select: { id: true, displayName: true } },
      startDate: true,
      dueDate: true,
      estimate: true,
      priority: true,
      statusId: true,
      milestoneId: true,
      status: { select: { id: true, name: true } },
      labels: { select: { label: { select: { id: true, name: true } } } },
    },
  });
  if (!current) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }
  if (current.archivedAt !== null) {
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be edited');
  }
  assertDateOrder(
    input.startDate !== undefined ? input.startDate : toDateOnly(current.startDate),
    input.dueDate !== undefined ? input.dueDate : toDateOnly(current.dueDate),
  );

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

    let nextStatusName: string | null = null;
    if (statusId !== undefined) {
      data.statusId = statusId;
      // Keep manual board order consistent when status changes through the
      // existing PATCH path (e.g. task detail status control).
      if (statusId !== current.statusId) {
        const targetStatus = await tx.projectWorkflowStatus.findFirst({
          where: { id: statusId, projectId },
          select: { id: true, name: true },
        });
        nextStatusName = targetStatus?.name ?? null;
        await tx.$queryRaw`SELECT id FROM project_workflow_statuses WHERE id = ${statusId} AND project_id = ${projectId} FOR UPDATE`;
        data.boardPosition = await getTopBoardPosition(tx, projectId, statusId);
      }
    }

    let nextAssigneeName: string | null = null;
    if (input.assigneeId !== undefined) {
      // Historical assignees are retained after access loss. Re-checking only
      // when the value actually changes avoids blocking edits of other fields.
      if (input.assigneeId !== current.assigneeId && input.assigneeId !== null) {
        await assertEligibleAssignee(tx, workspaceId, projectId, input.assigneeId);
      }
      if (input.assigneeId !== null) {
        const assignee = await tx.user.findUnique({
          where: { id: input.assigneeId },
          select: { id: true, displayName: true },
        });
        nextAssigneeName = assignee?.displayName ?? null;
      }
      data.assigneeId = input.assigneeId;
    }

    if (input.priority !== undefined) data.priority = input.priority;
    if (input.startDate !== undefined) data.startDate = fromDateOnly(input.startDate);
    if (input.dueDate !== undefined) data.dueDate = fromDateOnly(input.dueDate);
    if (input.estimate !== undefined) data.estimate = input.estimate;
    if (input.milestoneId !== undefined && input.milestoneId !== current.milestoneId) {
      if (input.milestoneId !== null) {
        await assertAssignableMilestone(tx, workspaceId, projectId, input.milestoneId);
      }
      data.milestoneId = input.milestoneId;
    }

    const labelIds =
      input.labelIds === undefined
        ? undefined
        : await resolveLabelIds(tx, projectId, input.labelIds);

    // A label-only patch has no scalar fields, and Prisma's updateMany with an
    // empty data object affects zero rows. Touch `updatedAt` so the same
    // conditional updateMany still guards label replacement against a
    // concurrent archive (one atomic guard for every metadata write).
    if (Object.keys(data).length === 0) {
      data.updatedAt = new Date();
    }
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

    if (labelIds !== undefined) {
      await replaceTaskLabels(tx, taskId, projectId, labelIds);
    }

    const events: Parameters<typeof recordTaskActivities>[1] = [];
    const base = { workspaceId: current.workspaceId, projectId, taskId, actorUserId };

    if (input.title !== undefined && input.title !== current.title) {
      events.push({
        ...base,
        eventType: 'TASK_TITLE_CHANGED',
        metadata: { fromTitle: current.title, toTitle: input.title },
      });
    }

    if (input.description !== undefined) {
      const nextDescription = input.description?.trim() ? input.description : null;
      const prevDescription = current.description;
      if (nextDescription !== prevDescription) {
        events.push({
          ...base,
          eventType: 'TASK_DESCRIPTION_CHANGED',
          metadata: {
            fromHasValue: prevDescription !== null && prevDescription.length > 0,
            toHasValue: nextDescription !== null && nextDescription.length > 0,
          },
        });
      }
    }

    if (statusId !== undefined && statusId !== current.statusId) {
      events.push({
        ...base,
        eventType: 'TASK_STATUS_CHANGED',
        metadata: {
          fromStatusId: current.statusId,
          fromStatusName: current.status.name,
          toStatusId: statusId,
          toStatusName: nextStatusName ?? '',
        },
      });
    }

    if (input.assigneeId !== undefined && input.assigneeId !== current.assigneeId) {
      events.push({
        ...base,
        eventType: 'TASK_ASSIGNEE_CHANGED',
        metadata: {
          fromAssigneeId: current.assigneeId,
          fromAssigneeName: current.assignee?.displayName ?? null,
          toAssigneeId: input.assigneeId,
          toAssigneeName: input.assigneeId === null ? null : nextAssigneeName,
        },
      });
    }

    if (input.priority !== undefined && input.priority !== current.priority) {
      events.push({
        ...base,
        eventType: 'TASK_PRIORITY_CHANGED',
        metadata: { fromPriority: current.priority, toPriority: input.priority },
      });
    }

    const currentStart = toDateOnly(current.startDate);
    if (input.startDate !== undefined && input.startDate !== currentStart) {
      events.push({
        ...base,
        eventType: 'TASK_START_DATE_CHANGED',
        metadata: { fromStartDate: currentStart, toStartDate: input.startDate },
      });
    }

    const currentDue = toDateOnly(current.dueDate);
    if (input.dueDate !== undefined && input.dueDate !== currentDue) {
      events.push({
        ...base,
        eventType: 'TASK_DUE_DATE_CHANGED',
        metadata: { fromDueDate: currentDue, toDueDate: input.dueDate },
      });
    }

    if (input.estimate !== undefined && input.estimate !== current.estimate) {
      events.push({
        ...base,
        eventType: 'TASK_ESTIMATE_CHANGED',
        metadata: { fromEstimate: current.estimate, toEstimate: input.estimate },
      });
    }

    if (labelIds !== undefined) {
      const before = current.labels.map((l) => l.label);
      const beforeIds = new Set(before.map((l) => l.id));
      const afterIds = new Set(labelIds);
      const changed =
        beforeIds.size !== afterIds.size ||
        [...beforeIds].some((id) => !afterIds.has(id)) ||
        [...afterIds].some((id) => !beforeIds.has(id));
      if (changed) {
        const afterLabels = await tx.projectLabel.findMany({
          where: { projectId, id: { in: labelIds } },
          select: { id: true, name: true },
        });
        const byId = new Map(afterLabels.map((l) => [l.id, l]));
        const added = labelIds
          .filter((id) => !beforeIds.has(id))
          .map((id) => byId.get(id))
          .filter((l): l is { id: string; name: string } => !!l);
        const removed = before.filter((l) => !afterIds.has(l.id));
        events.push({
          ...base,
          eventType: 'TASK_LABELS_CHANGED',
          metadata: { added, removed },
        });
      }
    }

    await recordTaskActivities(tx, events);
    await scheduleTaskDueDateReminders(taskId, tx);
  });

  await publishCommittedTaskChange({
    workspaceId,
    projectId,
    taskId,
    actorUserId,
    kind: 'TASK_UPDATED',
  });

  const updatedTask = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, key: true, updatedAt: true, assigneeId: true },
  });
  if (updatedTask) {
    const assignmentRecipientUserId =
      input.assigneeId !== undefined &&
      input.assigneeId !== current.assigneeId &&
      input.assigneeId !== null
        ? input.assigneeId
        : null;
    await notifyTaskMutation({
      workspaceId,
      projectId,
      taskId,
      actorUserId,
      kind: 'TASK_UPDATED',
      taskKey: updatedTask.key,
      updatedAtIso: updatedTask.updatedAt.toISOString(),
      assignmentRecipientUserId,
    });
  }

  return toTaskResult(taskId, projectId, actorUserId);
}

export async function moveTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  input: MoveTaskInput,
): Promise<TaskResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);

  const current = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: {
      id: true,
      statusId: true,
      archivedAt: true,
      updatedAt: true,
      status: { select: { id: true, name: true } },
    },
  });
  if (!current) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }
  if (current.archivedAt !== null) {
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be moved');
  }

  const expectedUpdatedAt = new Date(input.expectedUpdatedAt);
  if (Number.isNaN(expectedUpdatedAt.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid expectedUpdatedAt value');
  }
  if (expectedUpdatedAt.getTime() !== current.updatedAt.getTime()) {
    throw new AppError(409, 'TASK_MOVE_CONFLICT', 'Task changed elsewhere. Refresh and try again.');
  }

  await prisma.$transaction(async (tx) => {
    const targetStatusId = await resolveStatusId(tx, projectId, input.statusId);

    const fresh = await tx.task.findFirst({
      where: { id: taskId, projectId },
      select: { id: true, statusId: true, archivedAt: true, updatedAt: true },
    });
    if (!fresh) {
      throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
    }
    if (fresh.archivedAt !== null) {
      throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be moved');
    }
    if (fresh.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new AppError(
        409,
        'TASK_MOVE_CONFLICT',
        'Task changed elsewhere. Refresh and try again.',
      );
    }

    // Serialize position calculations within the target status column (including empty columns).
    await tx.$queryRaw`SELECT id FROM project_workflow_statuses WHERE id = ${targetStatusId} AND project_id = ${projectId} FOR UPDATE`;

    const boardPosition = await computeMovedBoardPosition(tx, {
      projectId,
      statusId: targetStatusId,
      taskId,
      beforeTaskId: input.beforeTaskId ?? null,
      afterTaskId: input.afterTaskId ?? null,
    });

    const result = await tx.task.updateMany({
      where: {
        id: taskId,
        projectId,
        archivedAt: null,
        updatedAt: expectedUpdatedAt,
      },
      data: {
        statusId: targetStatusId,
        boardPosition,
      },
    });

    if (result.count === 0) {
      const existing = await tx.task.findFirst({
        where: { id: taskId, projectId },
        select: { id: true, archivedAt: true, updatedAt: true },
      });
      if (!existing) {
        throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
      }
      if (existing.archivedAt !== null) {
        throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be moved');
      }
      if (existing.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
        throw new AppError(
          409,
          'TASK_MOVE_CONFLICT',
          'Task changed elsewhere. Refresh and try again.',
        );
      }
      throw new AppError(
        409,
        'TASK_MOVE_CONFLICT',
        'Task could not be moved. Refresh and try again.',
      );
    }

    if (targetStatusId !== current.statusId) {
      const toStatus = await tx.projectWorkflowStatus.findFirst({
        where: { id: targetStatusId, projectId },
        select: { id: true, name: true },
      });
      await recordTaskActivity(tx, {
        workspaceId,
        projectId,
        taskId,
        actorUserId,
        eventType: 'TASK_STATUS_CHANGED',
        metadata: {
          fromStatusId: current.statusId,
          fromStatusName: current.status.name,
          toStatusId: targetStatusId,
          toStatusName: toStatus?.name ?? '',
        },
      });
    }
  });

  await scheduleTaskDueDateReminders(taskId);

  await publishCommittedTaskChange({
    workspaceId,
    projectId,
    taskId,
    actorUserId,
    kind: 'TASK_MOVED',
  });

  const movedTask = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, key: true, updatedAt: true },
  });
  if (movedTask) {
    await notifyTaskMutation({
      workspaceId,
      projectId,
      taskId,
      actorUserId,
      kind: 'TASK_MOVED',
      taskKey: movedTask.key,
      updatedAtIso: movedTask.updatedAt.toISOString(),
    });
  }

  return toTaskResult(taskId, projectId, actorUserId);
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
    return toTaskResult(taskId, projectId, actorUserId);
  }

  const changed = await prisma.$transaction(async (tx) => {
    const result = await tx.task.updateMany({
      where: { id: taskId, projectId, archivedAt: archived ? null : { not: null } },
      data: { archivedAt: archived ? new Date() : null },
    });

    if (result.count === 0) {
      const existing = await tx.task.findFirst({
        where: { id: taskId, projectId },
        select: { id: true, archivedAt: true },
      });
      if (!existing) {
        throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
      }
      // Lost race to another lifecycle change; keep idempotent response.
      return false;
    }

    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      taskId,
      actorUserId,
      eventType: archived ? 'TASK_ARCHIVED' : 'TASK_RESTORED',
      metadata: {},
    });
    await scheduleTaskDueDateReminders(taskId, tx);
    return true;
  });

  if (changed) {
    const kind = archived ? 'TASK_ARCHIVED' : 'TASK_RESTORED';
    await publishCommittedTaskChange({
      workspaceId,
      projectId,
      taskId,
      actorUserId,
      kind,
    });
    const changedTask = await prisma.task.findFirst({
      where: { id: taskId, projectId, workspaceId },
      select: { id: true, key: true, updatedAt: true },
    });
    if (changedTask) {
      await notifyTaskMutation({
        workspaceId,
        projectId,
        taskId,
        actorUserId,
        kind,
        taskKey: changedTask.key,
        updatedAtIso: changedTask.updatedAt.toISOString(),
      });
    }
  }

  return toTaskResult(taskId, projectId, actorUserId);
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

export interface TaskMetadataFilters {
  assigneeId?: string | null;
  priority?: TaskPriority[];
  labelId?: string;
  milestoneId?: string;
  due?: 'OVERDUE' | 'UPCOMING' | 'NONE';
}

/**
 * Pure, allowlisted metadata filter fragment shared with the future task list
 * (F16) and board (F17). Unknown keys are ignored. The caller owns project/tenant
 * scoping, pagination, status/search filters, and the reference date.
 */
export function buildTaskMetadataWhere(
  filters: TaskMetadataFilters,
  options: { referenceDate?: string; projectId?: string } = {},
): Prisma.TaskWhereInput {
  const where: Prisma.TaskWhereInput = {};

  if (Object.prototype.hasOwnProperty.call(filters, 'assigneeId')) {
    where.assigneeId = filters.assigneeId ?? null;
  }

  if (Array.isArray(filters.priority) && filters.priority.length > 0) {
    where.priority = { in: filters.priority };
  }

  if (typeof filters.labelId === 'string' && filters.labelId.length > 0) {
    where.labels = {
      some: {
        labelId: filters.labelId,
        ...(options.projectId ? { projectId: options.projectId } : {}),
      },
    };
  }

  if (typeof filters.milestoneId === 'string' && filters.milestoneId.length > 0) {
    where.milestoneId = filters.milestoneId;
  }

  if (filters.due && options.referenceDate) {
    const reference = new Date(`${options.referenceDate}T00:00:00.000Z`);
    if (!Number.isNaN(reference.getTime())) {
      if (filters.due === 'OVERDUE') where.dueDate = { lt: reference };
      else if (filters.due === 'UPCOMING') where.dueDate = { gte: reference };
      else where.dueDate = null;
    }
  }

  return where;
}

/**
 * Escapes LIKE metacharacters so a literal `%`, `_`, or `\` in user input does
 * not broaden the search. MySQL uses `\` as the default LIKE escape character.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

const BOARD_POSITION_STEP = 1024;

type BoardPositionDb = Pick<Prisma.TransactionClient, 'task'>;

async function getTopBoardPosition(
  db: BoardPositionDb,
  projectId: string,
  statusId: string,
): Promise<number> {
  const first = await db.task.findFirst({
    where: { projectId, statusId, archivedAt: null },
    orderBy: [{ boardPosition: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
    select: { boardPosition: true },
  });
  return (first?.boardPosition ?? 0) - BOARD_POSITION_STEP;
}

function assertValidAnchorIds(input: {
  taskId: string;
  beforeTaskId?: string | null | undefined;
  afterTaskId?: string | null | undefined;
}): void {
  const { taskId, beforeTaskId, afterTaskId } = input;
  if (beforeTaskId && beforeTaskId === taskId) {
    throw new AppError(
      400,
      'TASK_MOVE_INVALID_ANCHOR',
      'beforeTaskId cannot reference the moved task',
    );
  }
  if (afterTaskId && afterTaskId === taskId) {
    throw new AppError(
      400,
      'TASK_MOVE_INVALID_ANCHOR',
      'afterTaskId cannot reference the moved task',
    );
  }
  if (beforeTaskId && afterTaskId && beforeTaskId === afterTaskId) {
    throw new AppError(
      400,
      'TASK_MOVE_INVALID_ANCHOR',
      'Move anchors must reference different tasks',
    );
  }
}

async function rebalanceColumnPositions(
  tx: Prisma.TransactionClient,
  projectId: string,
  statusId: string,
): Promise<void> {
  const rows = await tx.task.findMany({
    where: { projectId, statusId, archivedAt: null },
    orderBy: [{ boardPosition: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
    select: { id: true },
  });
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    // updateMany avoids Prisma @updatedAt auto-bump for unrelated tasks.
    await tx.task.updateMany({
      where: { id: row.id, projectId },
      data: { boardPosition: (index + 1) * BOARD_POSITION_STEP },
    });
  }
}

async function computeMovedBoardPosition(
  tx: Prisma.TransactionClient,
  params: {
    projectId: string;
    statusId: string;
    taskId: string;
    beforeTaskId?: string | null | undefined;
    afterTaskId?: string | null | undefined;
  },
): Promise<number> {
  const { projectId, statusId, taskId, beforeTaskId, afterTaskId } = params;
  assertValidAnchorIds({ taskId, beforeTaskId, afterTaskId });

  const anchorIds = [beforeTaskId, afterTaskId].filter((id): id is string => !!id);
  const anchors =
    anchorIds.length === 0
      ? []
      : await tx.task.findMany({
          where: { id: { in: anchorIds }, projectId, statusId, archivedAt: null },
          select: { id: true, boardPosition: true },
        });

  const byId = new Map(anchors.map((a) => [a.id, a]));
  const before = beforeTaskId ? (byId.get(beforeTaskId) ?? null) : null;
  const after = afterTaskId ? (byId.get(afterTaskId) ?? null) : null;

  if (beforeTaskId && !before) {
    throw new AppError(409, 'TASK_MOVE_CONFLICT', 'Board order changed. Refresh and try again.');
  }
  if (afterTaskId && !after) {
    throw new AppError(409, 'TASK_MOVE_CONFLICT', 'Board order changed. Refresh and try again.');
  }

  // No anchors: place at top of column (most visible, consistent with create/status-change).
  if (!before && !after) {
    return getTopBoardPosition(tx, projectId, statusId);
  }

  // Place before `after` anchor (i.e. after comes immediately after moved task).
  if (!before && after) {
    const prev = await tx.task.findFirst({
      where: {
        projectId,
        statusId,
        archivedAt: null,
        id: { not: taskId },
        OR: [
          { boardPosition: { lt: after.boardPosition } },
          {
            boardPosition: after.boardPosition,
            id: { lt: after.id },
          },
        ],
      },
      orderBy: [{ boardPosition: 'desc' }, { updatedAt: 'asc' }, { id: 'desc' }],
      select: { id: true, boardPosition: true },
    });
    if (!prev) {
      return after.boardPosition - BOARD_POSITION_STEP;
    }
    if (afterTaskId && prev.id === afterTaskId) {
      // Should not happen, but guard.
      return after.boardPosition - BOARD_POSITION_STEP;
    }
    const gap = after.boardPosition - prev.boardPosition;
    if (gap > 1) {
      return prev.boardPosition + Math.floor(gap / 2);
    }
    await rebalanceColumnPositions(tx, projectId, statusId);
    return computeMovedBoardPosition(tx, {
      projectId,
      statusId,
      taskId,
      beforeTaskId,
      afterTaskId,
    });
  }

  // Place after `before` anchor.
  if (before && !after) {
    const next = await tx.task.findFirst({
      where: {
        projectId,
        statusId,
        archivedAt: null,
        id: { not: taskId },
        OR: [
          { boardPosition: { gt: before.boardPosition } },
          {
            boardPosition: before.boardPosition,
            id: { gt: before.id },
          },
        ],
      },
      orderBy: [{ boardPosition: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
      select: { id: true, boardPosition: true },
    });
    if (!next) {
      return before.boardPosition + BOARD_POSITION_STEP;
    }
    const gap = next.boardPosition - before.boardPosition;
    if (gap > 1) {
      return before.boardPosition + Math.floor(gap / 2);
    }
    await rebalanceColumnPositions(tx, projectId, statusId);
    return computeMovedBoardPosition(tx, {
      projectId,
      statusId,
      taskId,
      beforeTaskId,
      afterTaskId,
    });
  }

  // Both anchors provided: validate adjacency/order and place between.
  if (before && after) {
    if (before.id === after.id) {
      throw new AppError(
        400,
        'TASK_MOVE_INVALID_ANCHOR',
        'Move anchors must reference different tasks',
      );
    }
    // Ensure before comes before after in current order.
    const beforeFirst =
      before.boardPosition < after.boardPosition ||
      (before.boardPosition === after.boardPosition && before.id < after.id);
    if (!beforeFirst) {
      throw new AppError(400, 'TASK_MOVE_INVALID_ANCHOR', 'Move anchors are in an invalid order');
    }

    // Validate no visible active task exists between anchors (stale context guard).
    const middle = await tx.task.findFirst({
      where: {
        projectId,
        statusId,
        archivedAt: null,
        id: { notIn: [taskId, before.id, after.id] },
        AND: [
          {
            OR: [
              { boardPosition: { gt: before.boardPosition } },
              { boardPosition: before.boardPosition, id: { gt: before.id } },
            ],
          },
          {
            OR: [
              { boardPosition: { lt: after.boardPosition } },
              { boardPosition: after.boardPosition, id: { lt: after.id } },
            ],
          },
        ],
      },
      select: { id: true },
    });
    if (middle) {
      throw new AppError(409, 'TASK_MOVE_CONFLICT', 'Board order changed. Refresh and try again.');
    }

    const gap = after.boardPosition - before.boardPosition;
    if (gap > 1) {
      return before.boardPosition + Math.floor(gap / 2);
    }
    await rebalanceColumnPositions(tx, projectId, statusId);
    return computeMovedBoardPosition(tx, {
      projectId,
      statusId,
      taskId,
      beforeTaskId,
      afterTaskId,
    });
  }

  return getTopBoardPosition(tx, projectId, statusId);
}

function buildTaskOrderBy(
  sort: TaskListSort,
  direction: Prisma.SortOrder,
): Prisma.TaskOrderByWithRelationInput[] {
  switch (sort) {
    case 'createdAt':
      return [{ createdAt: direction }, { id: direction }];
    case 'updatedAt':
      return [{ updatedAt: direction }, { id: direction }];
    case 'dueDate':
      return [{ dueDate: direction }, { id: direction }];
    case 'priority':
      return [{ priority: direction }, { id: direction }];
    case 'key':
      return [{ key: direction }, { id: direction }];
  }
}

/**
 * Bounded, project-scoped task list. Authorization is identical to task reads:
 * the actor must currently be able to read the project. Filter values are
 * already parsed and allowlisted by `taskListQuerySchema`.
 */
export interface TaskBoardStatusDto {
  id: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
  position: number;
}

export interface TaskBoardColumnDto {
  status: TaskBoardStatusDto;
  total: number;
  items: TaskListItemDto[];
  hasMore: boolean;
}

export interface TaskBoardDto {
  projectId: string;
  limit: number;
  total: number;
  columns: TaskBoardColumnDto[];
}

export async function listSubtasks(
  workspaceId: string,
  projectId: string,
  parentTaskId: string,
  actorUserId: string,
  query: SubtaskListQueryInput,
): Promise<SubtaskListResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);

  const parent = await prisma.task.findFirst({
    where: { id: parentTaskId, projectId },
    select: { id: true },
  });
  if (!parent) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }

  const where: Prisma.TaskWhereInput = { projectId, parentTaskId };
  if (query.archived === 'ACTIVE') where.archivedAt = null;
  else if (query.archived === 'ARCHIVED') where.archivedAt = { not: null };

  const [rows, total, progress] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: taskListItemSelect,
    }),
    prisma.task.count({ where }),
    getSubtaskProgress(prisma, projectId, parentTaskId),
  ]);

  return {
    parentTaskId,
    progress,
    items: rows.map((row) => toBaseDto(row)),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getProjectBoard(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: BoardQueryInput,
): Promise<TaskBoardDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);

  if (access.projectStatus !== 'ARCHIVED') {
    await ensureWorkflowStatusDefaults(projectId);
  }

  const activeStatuses = await prisma.projectWorkflowStatus.findMany({
    where: { projectId, isActive: true },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    take: 50,
    select: { id: true, key: true, name: true, category: true, color: true, position: true },
  });

  if (activeStatuses.length === 0) {
    return { projectId, limit: query.limit, total: 0, columns: [] };
  }

  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  const referenceDate = todayInTimeZone(actor?.timeZone ?? 'UTC');

  const metadataWhere = buildTaskMetadataWhere(
    {
      ...(query.assigneeId !== undefined
        ? { assigneeId: query.assigneeId === 'UNASSIGNED' ? null : query.assigneeId }
        : {}),
      ...(query.priority ? { priority: [query.priority] } : {}),
      ...(query.labelId ? { labelId: query.labelId } : {}),
      ...(query.milestoneId ? { milestoneId: query.milestoneId } : {}),
      ...(query.due ? { due: query.due } : {}),
    },
    { referenceDate, projectId },
  );

  const sharedWhere: Prisma.TaskWhereInput = {
    AND: [
      { projectId, archivedAt: null, statusId: { in: activeStatuses.map((s) => s.id) } },
      metadataWhere,
    ],
  };

  const counts = await prisma.task.groupBy({
    by: ['statusId'],
    where: sharedWhere,
    _count: { _all: true },
  });
  const countByStatusId = new Map(counts.map((row) => [row.statusId, row._count._all]));

  const columns = await Promise.all(
    activeStatuses.map(async (status) => {
      const total = countByStatusId.get(status.id) ?? 0;
      const rows = await prisma.task.findMany({
        where: {
          AND: [{ projectId, archivedAt: null, statusId: status.id }, metadataWhere],
        },
        orderBy: [{ boardPosition: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
        take: query.limit,
        select: taskListItemSelect,
      });
      const items = rows.map((row) => toBaseDto(row));
      return {
        status: {
          id: status.id,
          key: status.key,
          name: status.name,
          category: status.category,
          color: status.color,
          position: status.position,
        },
        total,
        items,
        hasMore: total > items.length,
      };
    }),
  );

  return {
    projectId,
    limit: query.limit,
    total: columns.reduce((sum, column) => sum + column.total, 0),
    columns,
  };
}

export async function listTasks(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: TaskListQueryInput,
): Promise<TaskListResult> {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);

  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  const referenceDate = todayInTimeZone(actor?.timeZone ?? 'UTC');

  const conditions: Prisma.TaskWhereInput[] = [];

  if (query.statusId !== undefined) {
    // `where.projectId` scopes this; a foreign status id simply matches no rows.
    conditions.push({ statusId: query.statusId });
  }

  if (query.q !== undefined) {
    const contains = escapeLikePattern(query.q);
    conditions.push({ OR: [{ key: { contains } }, { title: { contains } }] });
  }

  const metadataWhere = buildTaskMetadataWhere(
    {
      ...(query.assigneeId !== undefined
        ? { assigneeId: query.assigneeId === 'UNASSIGNED' ? null : query.assigneeId }
        : {}),
      ...(query.priority !== undefined ? { priority: [query.priority] } : {}),
      ...(query.labelId !== undefined ? { labelId: query.labelId } : {}),
      ...(query.milestoneId !== undefined ? { milestoneId: query.milestoneId } : {}),
      ...(query.due !== undefined ? { due: query.due } : {}),
    },
    { referenceDate, projectId },
  );
  if (Object.keys(metadataWhere).length > 0) {
    conditions.push(metadataWhere);
  }

  const where: Prisma.TaskWhereInput = { projectId };
  if (query.archived === 'ACTIVE') where.archivedAt = null;
  else if (query.archived === 'ARCHIVED') where.archivedAt = { not: null };
  if (conditions.length > 0) where.AND = conditions;

  const [rows, total] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy: buildTaskOrderBy(query.sort, query.direction),
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: taskListItemSelect,
    }),
    prisma.task.count({ where }),
  ]);

  return {
    items: rows.map(toBaseDto),
    page: query.page,
    limit: query.limit,
    total,
  };
}
