import type { Prisma } from '../generated/prisma/client.js';
import {
  TaskRecurrenceStatus,
  TaskRecurrenceInstanceStatus,
  TaskActivityEventType,
} from '../generated/prisma/client.js';
import type { ProjectRole, WorkspaceRole } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { resolveProjectAccess, assertProjectNotArchived } from './project-access.js';
import { canWriteTaskAccess } from '../policies/workspace.policy.js';
import { scheduleTaskDueDateReminders } from './task-reminder.service.js';
import { publishTaskChanged } from '../realtime/task-realtime.publisher.js';
import { createNotificationsForRecipients } from './notification.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';

type Db = Prisma.TransactionClient | typeof prisma;
type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
type EndType = 'NEVER' | 'ON_DATE' | 'AFTER_OCCURRENCES';
type RecStatus = 'ACTIVE' | 'PAUSED' | 'ENDED';
type Weekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

const WEEKDAY_TO_JS: Record<Weekday, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const MAX_CATCHUP_PER_RUN = 5;
const MAX_RECURRENCES_PER_PROJECT = 50;

type CreateRecurrenceInput = {
  title: string;
  description?: string | null | undefined;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' | undefined;
  estimate?: number | null | undefined;
  assigneeId?: string | null | undefined;
  labelIds?: string[] | undefined;
  dueOffsetDays?: number | undefined;
  frequency: Frequency;
  interval: number;
  daysOfWeek?: Weekday[] | undefined;
  startDate: string;
  timeZone?: string | undefined;
  endType: EndType;
  endDate?: string | null | undefined;
  maxOccurrences?: number | null | undefined;
};
type UpdateRecurrenceInput = CreateRecurrenceInput & { expectedUpdatedAt: string };

function isValidTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}
function getTimeZoneOffsetMinutes(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = dtf.formatToParts(date);
  const map = Object.fromEntries(
    parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return (asUtc - date.getTime()) / 60000;
}
function zonedLocalToUtc(dateOnly: string, hour: number, minute: number, timeZone: string): Date {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const naive = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, hour, minute, 0, 0);
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  let utcMs = naive;
  for (let i = 0; i < 3; i++) {
    const off = getTimeZoneOffsetMinutes(tz, new Date(utcMs));
    const next = naive - off * 60000;
    if (next === utcMs) break;
    utcMs = next;
  }
  return new Date(utcMs);
}
function toDateOnlyUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function addDays(dateOnly: string, days: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}
function parseDateOnly(dateOnly: string): Date {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1));
}
function daysInMonth(y: number, m1: number): number {
  return new Date(Date.UTC(y, m1, 0)).getUTCDate();
}
function compareDateOnly(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeTimeZone(tz?: string): string {
  const v = (tz ?? 'UTC').trim() || 'UTC';
  return isValidTimeZone(v) ? v : 'UTC';
}

function computeNextOccurrenceDate(input: {
  frequency: Frequency;
  interval: number;
  daysOfWeek: Weekday[] | null;
  dayOfMonth: number | null;
  startDate: string;
  endType: EndType;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrenceCount: number;
  afterDate: string; // exclusive lower bound (local date)
}): string | null {
  if (
    input.endType === 'AFTER_OCCURRENCES' &&
    input.maxOccurrences != null &&
    input.occurrenceCount >= input.maxOccurrences
  )
    return null;
  const limitGuard = 5000;
  let steps = 0;
  let candidate: string | null = null;
  if (input.frequency === 'DAILY') {
    // find k >= 0 such that start + k*interval > afterDate
    const start = parseDateOnly(input.startDate);
    const after = parseDateOnly(input.afterDate);
    const diffDays = Math.floor((after.getTime() - start.getTime()) / 86400000);
    let k = diffDays < 0 ? 0 : Math.floor(diffDays / input.interval) + 1;
    // ensure > afterDate
    while (steps++ < limitGuard) {
      const d = addDays(input.startDate, k * input.interval);
      if (compareDateOnly(d, input.afterDate) > 0 && compareDateOnly(d, input.startDate) >= 0) {
        candidate = d;
        break;
      }
      k++;
    }
  } else if (input.frequency === 'WEEKLY') {
    const days = new Set((input.daysOfWeek ?? []).map((d) => WEEKDAY_TO_JS[d]));
    // iterate days forward from max(startDate, afterDate+1)
    let d =
      compareDateOnly(input.afterDate, input.startDate) >= 0
        ? addDays(input.afterDate, 1)
        : input.startDate;
    // anchor week start to startDate's week (Sunday-based) for interval
    const start = parseDateOnly(input.startDate);
    const startWeekStart = addDays(input.startDate, -start.getUTCDay());
    while (steps++ < limitGuard) {
      if (compareDateOnly(d, input.startDate) >= 0 && days.has(parseDateOnly(d).getUTCDay())) {
        const weekStart = addDays(d, -parseDateOnly(d).getUTCDay());
        const diffWeeks = Math.floor(
          (parseDateOnly(weekStart).getTime() - parseDateOnly(startWeekStart).getTime()) /
            (7 * 86400000),
        );
        if (diffWeeks % input.interval === 0) {
          candidate = d;
          break;
        }
      }
      d = addDays(d, 1);
    }
  } else {
    // MONTHLY
    const [sy, sm, sd] = input.startDate.split('-').map(Number);
    const dom = input.dayOfMonth ?? sd ?? 1;
    // start from month of afterDate or startDate
    const base =
      compareDateOnly(input.afterDate, input.startDate) >= 0 ? input.afterDate : input.startDate;
    const [by, bm] = base.split('-').map(Number);
    // iterate months
    let monthsFromStart = (by! - sy!) * 12 + (bm! - 1 - (sm! - 1));
    if (monthsFromStart < 0) monthsFromStart = 0;
    let k = Math.floor(monthsFromStart / input.interval) * input.interval;
    while (steps++ < limitGuard) {
      const totalMonths = sm! - 1 + k;
      const y = sy! + Math.floor(totalMonths / 12);
      const m1 = (totalMonths % 12) + 1;
      const dim = daysInMonth(y, m1);
      const day = Math.min(Math.max(1, dom), dim);
      const d = `${String(y).padStart(4, '0')}-${String(m1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (
        compareDateOnly(d, input.afterDate) > 0 &&
        compareDateOnly(d, input.startDate) >= 0 &&
        k % input.interval === 0
      ) {
        candidate = d;
        break;
      }
      k += input.interval;
    }
  }
  if (!candidate) return null;
  if (input.endType === 'ON_DATE' && input.endDate && compareDateOnly(candidate, input.endDate) > 0)
    return null;
  if (
    input.endType === 'AFTER_OCCURRENCES' &&
    input.maxOccurrences != null &&
    input.occurrenceCount >= input.maxOccurrences
  )
    return null;
  return candidate;
}

function nextOccurrenceAtUtc(occurrenceDate: string, timeZone: string): Date {
  return zonedLocalToUtc(occurrenceDate, 9, 0, timeZone); // 09:00 local
}
type RecurrenceRow = Prisma.TaskRecurrenceGetPayload<{
  include: {
    labels: { include: { label: { select: { id: true; name: true; color: true } } } };
    createdBy: { select: { id: true; displayName: true } };
    assignee: { select: { id: true; displayName: true; email: true } };
    instances: {
      orderBy: { createdAt: 'desc' };
      take: 10;
      select: {
        id: true;
        occurrenceDate: true;
        scheduledFor: true;
        taskId: true;
        status: true;
        skipReason: true;
        createdAt: true;
      };
    };
  };
}>;

const recurrenceInclude = {
  labels: { include: { label: { select: { id: true, name: true, color: true } } } },
  createdBy: { select: { id: true, displayName: true } },
  assignee: { select: { id: true, displayName: true, email: true } },
  instances: {
    orderBy: { createdAt: 'desc' as const },
    take: 10,
    select: {
      id: true,
      occurrenceDate: true,
      scheduledFor: true,
      taskId: true,
      status: true,
      skipReason: true,
      createdAt: true,
    },
  },
};

function toDto(r: RecurrenceRow) {
  return {
    id: r.id,
    workspaceId: r.workspaceId,
    projectId: r.projectId,
    title: r.title,
    description: r.description,
    priority: r.priority,
    estimate: r.estimate,
    assignee: r.assignee
      ? { id: r.assignee.id, displayName: r.assignee.displayName, email: r.assignee.email }
      : null,
    labels: r.labels.map((l) => ({ id: l.label.id, name: l.label.name, color: l.label.color })),
    dueOffsetDays: r.dueOffsetDays,
    frequency: r.frequency,
    interval: r.interval,
    daysOfWeek: (r.daysOfWeek as Weekday[] | null) ?? null,
    dayOfMonth: r.dayOfMonth,
    timeZone: r.timeZone,
    startDate: toDateOnlyUtc(r.startDate),
    endType: r.endType,
    endDate: r.endDate ? toDateOnlyUtc(r.endDate) : null,
    maxOccurrences: r.maxOccurrences,
    status: r.status,
    pausedReason: r.pausedReason,
    nextOccurrenceAt: r.nextOccurrenceAt?.toISOString() ?? null,
    lastGeneratedAt: r.lastGeneratedAt?.toISOString() ?? null,
    occurrenceCount: r.occurrenceCount,
    createdBy: r.createdBy ? { id: r.createdBy.id, displayName: r.createdBy.displayName } : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    recentInstances: r.instances.map((i) => ({
      id: i.id,
      occurrenceDate: toDateOnlyUtc(i.occurrenceDate),
      scheduledFor: i.scheduledFor.toISOString(),
      taskId: i.taskId,
      status: i.status,
      skipReason: i.skipReason,
      createdAt: i.createdAt.toISOString(),
    })),
  };
}

function assertWriteAccess(access: {
  workspaceRole: WorkspaceRole;
  projectRole: ProjectRole | null;
  isCreatorWithoutRow: boolean;
}): void {
  if (!canWriteTaskAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
}

async function ensureProjectWritable(workspaceId: string, projectId: string, actorUserId: string) {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  assertWriteAccess(access);
  return access;
}
async function ensureProjectReadable(workspaceId: string, projectId: string, actorUserId: string) {
  return resolveProjectAccess(workspaceId, projectId, actorUserId);
}

async function validateTemplateRefs(
  db: Db,
  workspaceId: string,
  projectId: string,
  assigneeId: string | null | undefined,
  labelIds: string[] | undefined,
) {
  if (assigneeId) {
    const membership = await db.workspaceMembership.findFirst({
      where: { workspaceId, userId: assigneeId, status: TaskRecurrenceStatus.ACTIVE },
      select: { role: true, userId: true },
    });
    if (!membership)
      throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee must be an active workspace member');
    if ((membership.role as string) === 'GUEST')
      throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee must not be a guest');
    // basic project access check: for PRIVATE projects require membership or manager role; reuse canRead logic roughly by checking project
    const project = await db.project.findUnique({
      where: { id: projectId },
      select: { visibility: true },
    });
    if (project?.visibility === 'PRIVATE') {
      const pm = await db.projectMembership.findUnique({
        where: { projectId_userId: { projectId, userId: assigneeId } },
        select: { id: true },
      });
      const elevated = ['OWNER', 'ADMIN'].includes(membership.role);
      if (!pm && !elevated)
        throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee must have access to this project');
    }
  }
  let validLabelIds: string[] = [];
  if (labelIds && labelIds.length > 0) {
    const unique = [...new Set(labelIds)];
    const labels = await db.projectLabel.findMany({
      where: { projectId, id: { in: unique } },
      select: { id: true },
    });
    if (labels.length !== unique.length)
      throw new AppError(400, 'INVALID_LABEL', 'One or more labels are invalid for this project');
    validLabelIds = unique;
  }
  return { validLabelIds };
}

function computeInitialNext(input: {
  frequency: Frequency;
  interval: number;
  daysOfWeek: Weekday[] | null;
  dayOfMonth: number | null;
  startDate: string;
  endType: EndType;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrenceCount: number;
  timeZone: string;
}): Date | null {
  const todayInTz = new Intl.DateTimeFormat('en-CA', {
    timeZone: input.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const afterDate = addDays(todayInTz, -1); // allow today
  // But ensure >= startDate - 1
  const lower =
    compareDateOnly(addDays(input.startDate, -1), afterDate) > 0
      ? addDays(input.startDate, -1)
      : afterDate;
  const nextDate = computeNextOccurrenceDate({ ...input, afterDate: lower });
  if (!nextDate) return null;
  return nextOccurrenceAtUtc(nextDate, input.timeZone);
}

async function getRecurrenceOrThrow(
  db: Db,
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
) {
  const r = await db.taskRecurrence.findFirst({
    where: { id: recurrenceId, workspaceId, projectId },
    include: recurrenceInclude,
  });
  if (!r) throw new AppError(404, 'TASK_RECURRENCE_NOT_FOUND', 'Task recurrence not found');
  return r;
}

export async function createTaskRecurrence(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: CreateRecurrenceInput,
) {
  await ensureProjectWritable(workspaceId, projectId, actorUserId);
  const tz = normalizeTimeZone(input.timeZone);
  const { validLabelIds } = await validateTemplateRefs(
    prisma,
    workspaceId,
    projectId,
    input.assigneeId ?? null,
    input.labelIds,
  );
  const count = await prisma.taskRecurrence.count({
    where: {
      projectId,
      status: { in: [TaskRecurrenceStatus.ACTIVE, TaskRecurrenceStatus.PAUSED] },
    },
  });
  if (count >= MAX_RECURRENCES_PER_PROJECT)
    throw new AppError(409, 'RECURRENCE_LIMIT_REACHED', 'Project recurrence limit reached');
  const daysOfWeek = input.frequency === 'WEEKLY' ? (input.daysOfWeek ?? []) : null;
  const dayOfMonth = input.frequency === 'MONTHLY' ? Number(input.startDate.slice(8, 10)) : null;
  const nextOccurrenceAt = computeInitialNext({
    frequency: input.frequency,
    interval: input.interval,
    daysOfWeek,
    dayOfMonth,
    startDate: input.startDate,
    endType: input.endType,
    endDate: input.endDate ?? null,
    maxOccurrences: input.maxOccurrences ?? null,
    occurrenceCount: 0,
    timeZone: tz,
  });
  const row = await prisma.taskRecurrence.create({
    data: {
      workspaceId,
      projectId,
      createdByUserId: actorUserId,
      title: input.title,
      description: input.description ?? null,
      priority: input.priority ?? 'MEDIUM',
      estimate: input.estimate ?? null,
      assigneeId: input.assigneeId ?? null,
      dueOffsetDays: input.dueOffsetDays ?? 0,
      frequency: input.frequency,
      interval: input.interval,
      daysOfWeek: daysOfWeek as unknown as Prisma.InputJsonValue,
      dayOfMonth,
      timeZone: tz,
      startDate: parseDateOnly(input.startDate),
      endType: input.endType,
      endDate: input.endDate ? parseDateOnly(input.endDate) : null,
      maxOccurrences: input.maxOccurrences ?? null,
      status: TaskRecurrenceStatus.ACTIVE,
      nextOccurrenceAt,
      labels: { create: validLabelIds.map((labelId) => ({ labelId, projectId })) },
    },
    include: recurrenceInclude,
  });
  return { recurrence: toDto(row) };
}
export async function listTaskRecurrences(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: { page: number; limit: number; status?: RecStatus | undefined },
) {
  await ensureProjectReadable(workspaceId, projectId, actorUserId);
  const where: Prisma.TaskRecurrenceWhereInput = {
    workspaceId,
    projectId,
    ...(query.status ? { status: query.status } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.taskRecurrence.count({ where }),
    prisma.taskRecurrence.findMany({
      where,
      include: recurrenceInclude,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return {
    items: (rows as RecurrenceRow[]).map(toDto),
    page: query.page,
    limit: query.limit,
    total,
    hasMore: query.page * query.limit < total,
  };
}

export async function getTaskRecurrence(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  actorUserId: string,
) {
  await ensureProjectReadable(workspaceId, projectId, actorUserId);
  const row = await getRecurrenceOrThrow(prisma, workspaceId, projectId, recurrenceId);
  return { recurrence: toDto(row) };
}

export async function updateTaskRecurrence(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  actorUserId: string,
  input: UpdateRecurrenceInput,
) {
  await ensureProjectWritable(workspaceId, projectId, actorUserId);
  const existing = await getRecurrenceOrThrow(prisma, workspaceId, projectId, recurrenceId);
  if (existing.status === 'ENDED')
    throw new AppError(409, 'TASK_RECURRENCE_ENDED', 'Ended recurrence cannot be edited');
  const expected = new Date(input.expectedUpdatedAt);
  if (existing.updatedAt.getTime() !== expected.getTime())
    throw new AppError(
      409,
      'TASK_RECURRENCE_STALE',
      'Recurrence changed elsewhere. Refresh and try again.',
    );
  const tz = normalizeTimeZone(input.timeZone);
  const { validLabelIds } = await validateTemplateRefs(
    prisma,
    workspaceId,
    projectId,
    input.assigneeId ?? null,
    input.labelIds,
  );
  const daysOfWeek = input.frequency === 'WEEKLY' ? (input.daysOfWeek ?? []) : null;
  const dayOfMonth = input.frequency === 'MONTHLY' ? Number(input.startDate.slice(8, 10)) : null;
  const nextOccurrenceAt =
    existing.status === 'ACTIVE'
      ? computeInitialNext({
          frequency: input.frequency,
          interval: input.interval,
          daysOfWeek,
          dayOfMonth,
          startDate: input.startDate,
          endType: input.endType,
          endDate: input.endDate ?? null,
          maxOccurrences: input.maxOccurrences ?? null,
          occurrenceCount: existing.occurrenceCount,
          timeZone: tz,
        })
      : existing.nextOccurrenceAt;
  const row = await prisma.$transaction(async (tx) => {
    await tx.taskRecurrenceLabel.deleteMany({ where: { recurrenceId } });
    return tx.taskRecurrence.update({
      where: { id: recurrenceId },
      data: {
        title: input.title,
        description: input.description ?? null,
        priority: input.priority ?? 'MEDIUM',
        estimate: input.estimate ?? null,
        assigneeId: input.assigneeId ?? null,
        dueOffsetDays: input.dueOffsetDays ?? 0,
        frequency: input.frequency,
        interval: input.interval,
        daysOfWeek: daysOfWeek as unknown as Prisma.InputJsonValue,
        dayOfMonth,
        timeZone: tz,
        startDate: parseDateOnly(input.startDate),
        endType: input.endType,
        endDate: input.endDate ? parseDateOnly(input.endDate) : null,
        maxOccurrences: input.maxOccurrences ?? null,
        nextOccurrenceAt,
        labels: { create: validLabelIds.map((labelId) => ({ labelId, projectId })) },
      },
      include: recurrenceInclude,
    });
  });
  return { recurrence: toDto(row) };
}

async function setStatus(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  actorUserId: string,
  action: 'pause' | 'resume' | 'end',
) {
  await ensureProjectWritable(workspaceId, projectId, actorUserId);
  const existing = await getRecurrenceOrThrow(prisma, workspaceId, projectId, recurrenceId);
  if (action === 'end') {
    if (existing.status === 'ENDED') return { recurrence: toDto(existing) };
    const row = await prisma.taskRecurrence.update({
      where: { id: recurrenceId },
      data: {
        status: TaskRecurrenceStatus.ENDED,
        endedAt: new Date(),
        nextOccurrenceAt: null,
        pausedReason: null,
      },
      include: recurrenceInclude,
    });
    return { recurrence: toDto(row) };
  }
  if (action === 'pause') {
    if (existing.status === 'ENDED')
      throw new AppError(409, 'TASK_RECURRENCE_ENDED', 'Ended recurrence cannot be paused');
    if (existing.status === 'PAUSED') return { recurrence: toDto(existing) };
    const row = await prisma.taskRecurrence.update({
      where: { id: recurrenceId },
      data: {
        status: TaskRecurrenceStatus.PAUSED,
        pausedReason: 'MANUAL_PAUSE',
        nextOccurrenceAt: null,
      },
      include: recurrenceInclude,
    });
    return { recurrence: toDto(row) };
  }
  // resume
  if (existing.status === 'ENDED')
    throw new AppError(409, 'TASK_RECURRENCE_ENDED', 'Ended recurrence cannot be resumed');
  if (existing.status === 'ACTIVE') return { recurrence: toDto(existing) };
  const tz = normalizeTimeZone(existing.timeZone);
  const nextOccurrenceAt = computeInitialNext({
    frequency: existing.frequency,
    interval: existing.interval,
    daysOfWeek: (existing.daysOfWeek as Weekday[] | null) ?? null,
    dayOfMonth: existing.dayOfMonth,
    startDate: toDateOnlyUtc(existing.startDate),
    endType: existing.endType,
    endDate: existing.endDate ? toDateOnlyUtc(existing.endDate) : null,
    maxOccurrences: existing.maxOccurrences,
    occurrenceCount: existing.occurrenceCount,
    timeZone: tz,
  });
  const row = await prisma.taskRecurrence.update({
    where: { id: recurrenceId },
    data: {
      status: TaskRecurrenceStatus.ACTIVE,
      pausedReason: null,
      endedAt: null,
      nextOccurrenceAt,
    },
    include: recurrenceInclude,
  });
  return { recurrence: toDto(row) };
}

export async function pauseTaskRecurrence(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  actorUserId: string,
) {
  return setStatus(workspaceId, projectId, recurrenceId, actorUserId, 'pause');
}
export async function resumeTaskRecurrence(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  actorUserId: string,
) {
  return setStatus(workspaceId, projectId, recurrenceId, actorUserId, 'resume');
}
export async function endTaskRecurrence(
  workspaceId: string,
  projectId: string,
  recurrenceId: string,
  actorUserId: string,
) {
  return setStatus(workspaceId, projectId, recurrenceId, actorUserId, 'end');
}
async function resolveDefaultStatusId(tx: Db, projectId: string): Promise<string> {
  const status = await tx.projectWorkflowStatus.findFirst({
    where: { projectId, isActive: true, category: 'TODO' },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  if (!status)
    throw new AppError(409, 'NO_ACTIVE_TODO_STATUS', 'Project has no active TODO status');
  return status.id;
}

async function canCreatorWrite(
  db: Db,
  workspaceId: string,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const membership = await db.workspaceMembership.findFirst({
    where: { workspaceId, userId, status: TaskRecurrenceStatus.ACTIVE },
    select: { role: true },
  });
  if (!membership) return false;
  const role = membership.role as string;
  if (role === 'GUEST') return false;
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { visibility: true },
  });
  if (!project) return false;
  if (role === 'OWNER' || role === 'ADMIN') return true;
  const pm = await db.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { role: true },
  });
  if (!pm) return project.visibility === 'WORKSPACE';
  return ['MANAGER', 'CONTRIBUTOR'].includes(pm.role);
}

async function validateAssigneeForGeneration(
  db: Db,
  workspaceId: string,
  projectId: string,
  assigneeId: string | null,
): Promise<string | null> {
  if (!assigneeId) return null;
  const membership = await db.workspaceMembership.findFirst({
    where: { workspaceId, userId: assigneeId, status: TaskRecurrenceStatus.ACTIVE },
    select: { role: true },
  });
  if (!membership || (membership.role as string) === 'GUEST') return null;
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { visibility: true },
  });
  if (!project) return null;
  if (project.visibility === 'PRIVATE') {
    const pm = await db.projectMembership.findUnique({
      where: { projectId_userId: { projectId, userId: assigneeId } },
      select: { id: true },
    });
    const elevated = ['OWNER', 'ADMIN'].includes(membership.role);
    if (!pm && !elevated) return null;
  } else {
    const pm = await db.projectMembership.findUnique({
      where: { projectId_userId: { projectId, userId: assigneeId } },
      select: { role: true },
    });
    const elevated = ['OWNER', 'ADMIN'].includes(membership.role);
    if (!elevated && pm && !['MANAGER', 'CONTRIBUTOR', 'VIEWER'].includes(pm.role)) return null;
  }
  // must have task write access? for assignee spec said "active non-GUEST workspace member with task-write access to the project"
  const canWrite = await canCreatorWrite(db, workspaceId, projectId, assigneeId);
  return canWrite ? assigneeId : null;
}

async function filterValidLabels(db: Db, projectId: string, labelIds: string[]): Promise<string[]> {
  if (labelIds.length === 0) return [];
  const rows = await db.projectLabel.findMany({
    where: { projectId, id: { in: labelIds } },
    select: { id: true },
  });
  const ok = new Set(rows.map((r) => r.id));
  return labelIds.filter((id) => ok.has(id));
}

export async function dispatchDueTaskRecurrences(limit = 100): Promise<number> {
  const now = new Date();
  const due = await prisma.taskRecurrence.findMany({
    where: { status: TaskRecurrenceStatus.ACTIVE, nextOccurrenceAt: { lte: now } },
    orderBy: [{ nextOccurrenceAt: 'asc' }, { id: 'asc' }],
    take: Math.max(1, Math.min(limit, 200)),
    select: { id: true },
  });
  let processed = 0;
  for (const item of due) {
    try {
      const did = await processOneRecurrence(item.id, now);
      if (did) processed++;
    } catch (err) {
      // keep processing others; error will be surfaced by job retry/logging at caller level
      console.error('recurrence dispatch failed', item.id, err);
    }
  }
  return processed;
}

async function processOneRecurrence(recurrenceId: string, now: Date): Promise<boolean> {
  const result = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM task_recurrences WHERE id = ${recurrenceId} FOR UPDATE`;
    if (rows.length === 0)
      return {
        generated: false,
        generatedTasks: [] as Array<{
          taskId: string;
          workspaceId: string;
          projectId: string;
          actorUserId: string;
          key: string;
          assigneeId: string | null;
          updatedAtIso: string;
        }>,
      };
    const rec = await tx.taskRecurrence.findUnique({
      where: { id: recurrenceId },
      include: { labels: { select: { labelId: true } } },
    });
    if (!rec || rec.status !== 'ACTIVE' || !rec.nextOccurrenceAt || rec.nextOccurrenceAt > now)
      return {
        generated: false,
        generatedTasks: [] as Array<{
          taskId: string;
          workspaceId: string;
          projectId: string;
          actorUserId: string;
          key: string;
          assigneeId: string | null;
          updatedAtIso: string;
        }>,
      };

    const project = await tx.project.findUnique({
      where: { id: rec.projectId },
      select: { id: true, status: true, workspaceId: true, key: true, taskCounter: true },
    });
    if (!project || project.workspaceId !== rec.workspaceId) {
      await tx.taskRecurrence.update({
        where: { id: rec.id },
        data: {
          status: TaskRecurrenceStatus.PAUSED,
          pausedReason: 'PROJECT_NOT_FOUND',
          nextOccurrenceAt: null,
        },
      });
      return { generated: false };
    }
    if (project.status === 'ARCHIVED') {
      await tx.taskRecurrence.update({
        where: { id: rec.id },
        data: {
          status: TaskRecurrenceStatus.PAUSED,
          pausedReason: 'PROJECT_ARCHIVED',
          nextOccurrenceAt: null,
        },
      });
      return { generated: false };
    }
    const creatorId = rec.createdByUserId;
    if (!creatorId || !(await canCreatorWrite(tx, rec.workspaceId, rec.projectId, creatorId))) {
      await tx.taskRecurrence.update({
        where: { id: rec.id },
        data: {
          status: TaskRecurrenceStatus.PAUSED,
          pausedReason: 'ACTOR_NO_ACCESS',
          nextOccurrenceAt: null,
        },
      });
      return { generated: false };
    }

    const tz = normalizeTimeZone(rec.timeZone);
    let generatedAny = false;
    let occurrenceCount = rec.occurrenceCount;
    const generatedTasks: Array<{
      taskId: string;
      workspaceId: string;
      projectId: string;
      actorUserId: string;
      key: string;
      assigneeId: string | null;
      updatedAtIso: string;
    }> = [];
    let cursorAfter = addDays(toDateOnlyUtc(rec.nextOccurrenceAt), -1);
    for (let i = 0; i < MAX_CATCHUP_PER_RUN; i++) {
      const occDate = computeNextOccurrenceDate({
        frequency: rec.frequency,
        interval: rec.interval,
        daysOfWeek: (rec.daysOfWeek as unknown as Weekday[] | null) ?? null,
        dayOfMonth: rec.dayOfMonth,
        startDate: toDateOnlyUtc(rec.startDate),
        endType: rec.endType,
        endDate: rec.endDate ? toDateOnlyUtc(rec.endDate) : null,
        maxOccurrences: rec.maxOccurrences,
        occurrenceCount,
        afterDate: cursorAfter,
      });
      if (!occDate) {
        await tx.taskRecurrence.update({
          where: { id: rec.id },
          data: { status: TaskRecurrenceStatus.ENDED, endedAt: new Date(), nextOccurrenceAt: null },
        });
        break;
      }
      const scheduledFor = nextOccurrenceAtUtc(occDate, tz);
      if (scheduledFor > now) {
        await tx.taskRecurrence.update({
          where: { id: rec.id },
          data: { nextOccurrenceAt: scheduledFor },
        });
        break;
      }
      const existing = await tx.taskRecurrenceInstance.findUnique({
        where: {
          recurrenceId_occurrenceDate: {
            recurrenceId: rec.id,
            occurrenceDate: parseDateOnly(occDate),
          },
        },
        select: { id: true },
      });
      if (existing) {
        occurrenceCount += 1;
        cursorAfter = occDate;
        const nextDate = computeNextOccurrenceDate({
          frequency: rec.frequency,
          interval: rec.interval,
          daysOfWeek: (rec.daysOfWeek as unknown as Weekday[] | null) ?? null,
          dayOfMonth: rec.dayOfMonth,
          startDate: toDateOnlyUtc(rec.startDate),
          endType: rec.endType,
          endDate: rec.endDate ? toDateOnlyUtc(rec.endDate) : null,
          maxOccurrences: rec.maxOccurrences,
          occurrenceCount,
          afterDate: occDate,
        });
        const nextAt = nextDate ? nextOccurrenceAtUtc(nextDate, tz) : null;
        const endReached =
          !nextDate ||
          (rec.endType === 'AFTER_OCCURRENCES' &&
            rec.maxOccurrences != null &&
            occurrenceCount >= rec.maxOccurrences);
        await tx.taskRecurrence.update({
          where: { id: rec.id },
          data: {
            occurrenceCount,
            lastGeneratedAt: now,
            nextOccurrenceAt: endReached ? null : nextAt,
            status: endReached ? TaskRecurrenceStatus.ENDED : TaskRecurrenceStatus.ACTIVE,
            endedAt: endReached ? new Date() : null,
          },
        });
        continue;
      }

      const statusId = await resolveDefaultStatusId(tx, rec.projectId);
      const assigneeId = await validateAssigneeForGeneration(
        tx,
        rec.workspaceId,
        rec.projectId,
        rec.assigneeId,
      );
      const labelIds = await filterValidLabels(
        tx,
        rec.projectId,
        rec.labels.map((l) => l.labelId),
      );
      // allocate task key
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${rec.projectId} FOR UPDATE`;
      const p2 = await tx.project.findUnique({
        where: { id: rec.projectId },
        select: { key: true, taskCounter: true },
      });
      if (!p2) throw new Error('Project missing during recurrence generation');
      const nextNum = p2.taskCounter + 1;
      await tx.project.update({ where: { id: rec.projectId }, data: { taskCounter: nextNum } });
      const taskKey = `${p2.key}-${nextNum}`;
      const dueDate = addDays(occDate, rec.dueOffsetDays ?? 0);

      const createdTask = await tx.task.create({
        data: {
          workspaceId: rec.workspaceId,
          projectId: rec.projectId,
          key: taskKey,
          title: rec.title,
          description: rec.description ?? null,
          statusId,
          createdByUserId: creatorId,
          assigneeId,
          priority: rec.priority,
          startDate: null,
          dueDate: parseDateOnly(dueDate),
          estimate: rec.estimate ?? null,
          boardPosition: 0,
          recurrenceId: rec.id,
          recurrenceOccurrenceDate: parseDateOnly(occDate),
          labels: { create: labelIds.map((labelId) => ({ labelId, projectId: rec.projectId })) },
        },
        select: {
          id: true,
          key: true,
          workspaceId: true,
          projectId: true,
          updatedAt: true,
          assigneeId: true,
          title: true,
          statusId: true,
        },
      });
      await tx.taskActivity.create({
        data: {
          workspaceId: rec.workspaceId,
          projectId: rec.projectId,
          taskId: createdTask.id,
          actorUserId: creatorId,
          eventType: TaskActivityEventType.TASK_CREATED,
          metadata: { title: rec.title, statusId, priority: rec.priority },
        },
      });
      await tx.taskRecurrenceInstance.create({
        data: {
          recurrenceId: rec.id,
          workspaceId: rec.workspaceId,
          projectId: rec.projectId,
          occurrenceDate: parseDateOnly(occDate),
          scheduledFor,
          taskId: createdTask.id,
          status: TaskRecurrenceInstanceStatus.GENERATED,
          ...(assigneeId !== rec.assigneeId || labelIds.length !== rec.labels.length
            ? {
                warnings: {
                  assigneeDropped: assigneeId !== rec.assigneeId,
                  droppedLabelCount: rec.labels.length - labelIds.length,
                } satisfies Prisma.InputJsonValue,
              }
            : {}),
        },
      });
      await scheduleTaskDueDateReminders(createdTask.id, tx);

      occurrenceCount += 1;
      cursorAfter = occDate;
      generatedAny = true;
      const nextDate = computeNextOccurrenceDate({
        frequency: rec.frequency,
        interval: rec.interval,
        daysOfWeek: (rec.daysOfWeek as unknown as Weekday[] | null) ?? null,
        dayOfMonth: rec.dayOfMonth,
        startDate: toDateOnlyUtc(rec.startDate),
        endType: rec.endType,
        endDate: rec.endDate ? toDateOnlyUtc(rec.endDate) : null,
        maxOccurrences: rec.maxOccurrences,
        occurrenceCount,
        afterDate: occDate,
      });
      const nextAt = nextDate ? nextOccurrenceAtUtc(nextDate, tz) : null;
      const endReached =
        !nextDate ||
        (rec.endType === 'AFTER_OCCURRENCES' &&
          rec.maxOccurrences != null &&
          occurrenceCount >= rec.maxOccurrences);
      await tx.taskRecurrence.update({
        where: { id: rec.id },
        data: {
          occurrenceCount,
          lastGeneratedAt: now,
          nextOccurrenceAt: endReached ? null : nextAt,
          status: endReached ? TaskRecurrenceStatus.ENDED : TaskRecurrenceStatus.ACTIVE,
          endedAt: endReached ? new Date() : null,
          pausedReason: null,
        },
      });

      generatedTasks.push({
        taskId: createdTask.id,
        workspaceId: rec.workspaceId,
        projectId: rec.projectId,
        actorUserId: creatorId,
        key: createdTask.key,
        assigneeId: createdTask.assigneeId,
        updatedAtIso: createdTask.updatedAt.toISOString(),
      });
      if (endReached) break;
    }
    return { generated: generatedAny, generatedTasks };
  });

  // post-commit side effects
  for (const g of result.generatedTasks ?? []) {
    try {
      const task = await prisma.task.findUnique({
        where: { id: g.taskId },
        select: {
          id: true,
          projectId: true,
          workspaceId: true,
          statusId: true,
          assigneeId: true,
          priority: true,
          dueDate: true,
          startDate: true,
          updatedAt: true,
          archivedAt: true,
          boardPosition: true,
          parentTaskId: true,
        },
      });
      if (task) {
        publishTaskChanged({
          v: 1,
          kind: 'TASK_CREATED',
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          taskId: task.id,
          actorUserId: g.actorUserId,
          occurredAt: new Date().toISOString(),
          task: {
            id: task.id,
            projectId: task.projectId,
            workspaceId: task.workspaceId,
            statusId: task.statusId,
            assigneeId: task.assigneeId,
            priority: task.priority,
            dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null,
            startDate: task.startDate ? task.startDate.toISOString().slice(0, 10) : null,
            updatedAt: task.updatedAt.toISOString(),
            archivedAt: task.archivedAt ? task.archivedAt.toISOString() : null,
            boardPosition: task.boardPosition,
            parentTaskId: task.parentTaskId,
          },
        });
      }
    } catch {
      // best-effort
    }
    try {
      if (g.assigneeId && g.assigneeId !== g.actorUserId) {
        await createNotificationsForRecipients([
          {
            recipientUserId: g.assigneeId,
            actorUserId: g.actorUserId,
            type: 'TASK_ASSIGNED',
            workspaceId: g.workspaceId,
            projectId: g.projectId,
            taskId: g.taskId,
            dedupeKey: `task-assigned:${g.taskId}:${g.assigneeId}:${g.updatedAtIso}`,
            payload: { taskKey: g.key },
          },
        ]);
      }
    } catch {
      // best-effort
    }
  }
  return result.generated;
}
