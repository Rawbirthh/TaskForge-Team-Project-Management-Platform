import type { Prisma, WorkflowStatusCategory } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { todayInTimeZone } from '../lib/calendar-date.js';
import { getActiveMembership } from './membership.service.js';
import { buildAccessibleProjectsWhere, resolveProjectAccess } from './project-access.js';
import {
  MAX_CALENDAR_MILESTONE_ITEMS,
  MAX_CALENDAR_RANGE_DAYS,
  MAX_CALENDAR_TASK_ITEMS,
  type ProjectCalendarQueryInput,
  type WorkspaceCalendarQueryInput,
} from '../schemas/calendar.schemas.js';

type ArchivedFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';

interface CalendarFilters {
  from: string;
  to: string;
  assigneeId?: string | undefined;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' | undefined;
  statusCategory?: WorkflowStatusCategory | undefined;
  statusId?: string | undefined;
  milestoneId?: string | undefined;
  archived: ArchivedFilter;
}

const taskSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  project: { select: { id: true, key: true, name: true } },
  key: true,
  title: true,
  statusId: true,
  status: { select: { id: true, key: true, name: true, category: true, color: true } },
  assigneeId: true,
  assignee: { select: { id: true, displayName: true } },
  priority: true,
  startDate: true,
  dueDate: true,
  milestoneId: true,
  milestone: { select: { id: true, name: true, targetDate: true, status: true } },
  archivedAt: true,
  updatedAt: true,
} as const;

const milestoneSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  project: { select: { id: true, key: true, name: true } },
  name: true,
  targetDate: true,
  status: true,
} as const;

type TaskRow = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;
type MilestoneRow = Prisma.ProjectMilestoneGetPayload<{ select: typeof milestoneSelect }>;

export interface CalendarLimits {
  maxRangeDays: number;
  maxTaskItems: number;
  maxMilestoneItems: number;
}

export interface CalendarCounts {
  taskItems: number;
  milestoneItems: number;
  omittedTaskItems: number;
  omittedMilestoneItems: number;
}

export interface CalendarTaskItemDto {
  kind: 'task';
  id: string;
  workspaceId: string;
  projectId: string;
  project: { id: string; key: string; name: string };
  key: string;
  title: string;
  effectiveDate: string;
  startDate: string | null;
  dueDate: string | null;
  isStartDateOnly: boolean;
  status: {
    id: string;
    key: string;
    name: string;
    category: WorkflowStatusCategory;
    color: string | null;
  };
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  assignee: { id: string; displayName: string } | null;
  milestone: {
    id: string;
    name: string;
    targetDate: string | null;
    status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
  } | null;
  archivedAt: string | null;
  isOverdue: boolean;
}

export interface CalendarMilestoneItemDto {
  kind: 'milestone';
  id: string;
  workspaceId: string;
  projectId: string;
  project: { id: string; key: string; name: string };
  name: string;
  targetDate: string;
  status: 'OPEN' | 'COMPLETED' | 'ARCHIVED';
  isOverdue: boolean;
}

export interface CalendarResponseDto {
  scope: 'project' | 'workspace';
  workspaceId: string;
  projectId: string | null;
  projectIdFilter: string | null;
  from: string;
  to: string;
  timeZone: string;
  today: string;
  rangeDays: number;
  truncated: boolean;
  limits: CalendarLimits;
  counts: CalendarCounts;
  items: CalendarTaskItemDto[];
  milestones: CalendarMilestoneItemDto[];
}

// Hard defensive ceiling. Range is already bounded (max 62 days); this prevents
// pathological payloads while still allowing deterministic in-memory ordering
// before applying the user-facing cap.
const MAX_FETCH_TASK_ROWS = 2000;
const MAX_FETCH_MILESTONE_ROWS = 1000;

function toDateOnly(value: Date | null): string | null {
  if (value === null) return null;
  return value.toISOString().slice(0, 10);
}

function toDateFilterValue(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function inclusiveDayCount(from: string, to: string): number {
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  return Math.floor((toMs - fromMs) / 86_400_000) + 1;
}

function isTaskOverdue(row: TaskRow, today: string): boolean {
  if (row.archivedAt !== null) return false;
  if (row.status.category === 'DONE') return false;
  const due = toDateOnly(row.dueDate);
  return due !== null && due < today;
}

function isMilestoneOverdue(row: MilestoneRow, today: string): boolean {
  if (row.status !== 'OPEN') return false;
  const target = toDateOnly(row.targetDate);
  return target !== null && target < today;
}

function taskEffectiveDate(row: TaskRow): string {
  return (toDateOnly(row.dueDate) ?? toDateOnly(row.startDate)) as string;
}

function compareTasks(a: TaskRow, b: TaskRow): number {
  const byEffective = taskEffectiveDate(a).localeCompare(taskEffectiveDate(b));
  if (byEffective !== 0) return byEffective;

  const aDue = toDateOnly(a.dueDate) ?? '9999-12-31';
  const bDue = toDateOnly(b.dueDate) ?? '9999-12-31';
  if (aDue !== bDue) return aDue.localeCompare(bDue);

  const aStart = toDateOnly(a.startDate) ?? '9999-12-31';
  const bStart = toDateOnly(b.startDate) ?? '9999-12-31';
  if (aStart !== bStart) return aStart.localeCompare(bStart);

  const updated = b.updatedAt.getTime() - a.updatedAt.getTime();
  if (updated !== 0) return updated;

  const project = a.project.key.localeCompare(b.project.key);
  if (project !== 0) return project;

  const key = a.key.localeCompare(b.key);
  if (key !== 0) return key;

  return a.id.localeCompare(b.id);
}

function compareMilestones(a: MilestoneRow, b: MilestoneRow): number {
  const aTarget = toDateOnly(a.targetDate) ?? '9999-12-31';
  const bTarget = toDateOnly(b.targetDate) ?? '9999-12-31';
  if (aTarget !== bTarget) return aTarget.localeCompare(bTarget);

  const name = a.name.localeCompare(b.name);
  if (name !== 0) return name;

  const project = a.project.key.localeCompare(b.project.key);
  if (project !== 0) return project;

  return a.id.localeCompare(b.id);
}

function buildTaskWhere(projectIds: string[], filters: CalendarFilters): Prisma.TaskWhereInput {
  const fromDate = toDateFilterValue(filters.from);
  const toDate = toDateFilterValue(filters.to);
  const and: Prisma.TaskWhereInput[] = [
    { projectId: { in: projectIds } },
    {
      OR: [
        { dueDate: { gte: fromDate, lte: toDate } },
        {
          AND: [
            { dueDate: null },
            { startDate: { not: null } },
            { startDate: { gte: fromDate, lte: toDate } },
          ],
        },
      ],
    },
  ];

  if (filters.archived === 'ACTIVE') and.push({ archivedAt: null });
  else if (filters.archived === 'ARCHIVED') and.push({ archivedAt: { not: null } });

  if (filters.assigneeId !== undefined) {
    and.push({ assigneeId: filters.assigneeId === 'UNASSIGNED' ? null : filters.assigneeId });
  }

  if (filters.priority !== undefined) {
    and.push({ priority: filters.priority });
  }

  if (filters.statusCategory !== undefined) {
    and.push({ status: { is: { category: filters.statusCategory } } });
  }

  if (filters.statusId !== undefined) {
    and.push({ statusId: filters.statusId });
  }

  if (filters.milestoneId !== undefined) {
    and.push({ milestoneId: filters.milestoneId });
  }

  return { AND: and };
}

function buildMilestoneWhere(
  projectIds: string[],
  filters: CalendarFilters,
): Prisma.ProjectMilestoneWhereInput {
  const fromDate = toDateFilterValue(filters.from);
  const toDate = toDateFilterValue(filters.to);
  const and: Prisma.ProjectMilestoneWhereInput[] = [
    { projectId: { in: projectIds } },
    { targetDate: { not: null } },
    { targetDate: { gte: fromDate, lte: toDate } },
  ];

  if (filters.milestoneId !== undefined) {
    and.push({ id: filters.milestoneId });
  }

  return { AND: and };
}

function toTaskDto(row: TaskRow, today: string): CalendarTaskItemDto {
  const startDate = toDateOnly(row.startDate);
  const dueDate = toDateOnly(row.dueDate);
  const effectiveDate = (dueDate ?? startDate) as string;

  return {
    kind: 'task',
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    project: row.project,
    key: row.key,
    title: row.title,
    effectiveDate,
    startDate,
    dueDate,
    isStartDateOnly: dueDate === null && startDate !== null,
    status: row.status,
    priority: row.priority,
    assignee: row.assignee,
    milestone: row.milestone
      ? {
          id: row.milestone.id,
          name: row.milestone.name,
          targetDate: toDateOnly(row.milestone.targetDate),
          status: row.milestone.status,
        }
      : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    isOverdue: isTaskOverdue(row, today),
  };
}

function toMilestoneDto(row: MilestoneRow, today: string): CalendarMilestoneItemDto {
  return {
    kind: 'milestone',
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    project: row.project,
    name: row.name,
    targetDate: toDateOnly(row.targetDate) as string,
    status: row.status,
    isOverdue: isMilestoneOverdue(row, today),
  };
}

async function resolveActorToday(
  actorUserId: string,
): Promise<{ timeZone: string; today: string }> {
  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  const timeZone = actor?.timeZone ?? 'UTC';
  return { timeZone, today: todayInTimeZone(timeZone) };
}

async function loadCalendarData(
  projectIds: string[],
  filters: CalendarFilters,
): Promise<{
  items: TaskRow[];
  milestones: MilestoneRow[];
  truncated: boolean;
  omittedTaskItems: number;
  omittedMilestoneItems: number;
}> {
  if (projectIds.length === 0) {
    return {
      items: [],
      milestones: [],
      truncated: false,
      omittedTaskItems: 0,
      omittedMilestoneItems: 0,
    };
  }

  const [taskRows, milestoneRows] = await Promise.all([
    prisma.task.findMany({
      where: buildTaskWhere(projectIds, filters),
      select: taskSelect,
      take: MAX_FETCH_TASK_ROWS + 1,
    }),
    prisma.projectMilestone.findMany({
      where: buildMilestoneWhere(projectIds, filters),
      select: milestoneSelect,
      take: MAX_FETCH_MILESTONE_ROWS + 1,
    }),
  ]);

  const fetchTruncatedTasks = taskRows.length > MAX_FETCH_TASK_ROWS;
  const fetchTruncatedMilestones = milestoneRows.length > MAX_FETCH_MILESTONE_ROWS;
  const boundedTasks = taskRows.slice(0, MAX_FETCH_TASK_ROWS).sort(compareTasks);
  const boundedMilestones = milestoneRows
    .slice(0, MAX_FETCH_MILESTONE_ROWS)
    .sort(compareMilestones);

  const omittedByCapTasks = Math.max(0, boundedTasks.length - MAX_CALENDAR_TASK_ITEMS);
  const omittedByCapMilestones = Math.max(
    0,
    boundedMilestones.length - MAX_CALENDAR_MILESTONE_ITEMS,
  );

  const items = boundedTasks.slice(0, MAX_CALENDAR_TASK_ITEMS);
  const milestones = boundedMilestones.slice(0, MAX_CALENDAR_MILESTONE_ITEMS);

  return {
    items,
    milestones,
    truncated:
      fetchTruncatedTasks ||
      fetchTruncatedMilestones ||
      omittedByCapTasks > 0 ||
      omittedByCapMilestones > 0,
    omittedTaskItems: omittedByCapTasks + (fetchTruncatedTasks ? 1 : 0),
    omittedMilestoneItems: omittedByCapMilestones + (fetchTruncatedMilestones ? 1 : 0),
  };
}

function toResponse(
  params: {
    scope: 'project' | 'workspace';
    workspaceId: string;
    projectId: string | null;
    projectIdFilter: string | null;
    filters: CalendarFilters;
    timeZone: string;
    today: string;
  },
  data: Awaited<ReturnType<typeof loadCalendarData>>,
): CalendarResponseDto {
  return {
    scope: params.scope,
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    projectIdFilter: params.projectIdFilter,
    from: params.filters.from,
    to: params.filters.to,
    timeZone: params.timeZone,
    today: params.today,
    rangeDays: inclusiveDayCount(params.filters.from, params.filters.to),
    truncated: data.truncated,
    limits: {
      maxRangeDays: MAX_CALENDAR_RANGE_DAYS,
      maxTaskItems: MAX_CALENDAR_TASK_ITEMS,
      maxMilestoneItems: MAX_CALENDAR_MILESTONE_ITEMS,
    },
    counts: {
      taskItems: data.items.length,
      milestoneItems: data.milestones.length,
      omittedTaskItems: data.omittedTaskItems,
      omittedMilestoneItems: data.omittedMilestoneItems,
    },
    items: data.items.map((row) => toTaskDto(row, params.today)),
    milestones: data.milestones.map((row) => toMilestoneDto(row, params.today)),
  };
}

function emptyCalendarData(): Awaited<ReturnType<typeof loadCalendarData>> {
  return {
    items: [],
    milestones: [],
    truncated: false,
    omittedTaskItems: 0,
    omittedMilestoneItems: 0,
  };
}

export async function getProjectCalendar(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: ProjectCalendarQueryInput,
): Promise<CalendarResponseDto> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  const { timeZone, today } = await resolveActorToday(actorUserId);
  const filters: CalendarFilters = { ...query };

  // Archived/paused projects: hide project tasks/milestones from calendar views.
  if (access.projectStatus === 'ARCHIVED' || access.projectStatus === 'PAUSED') {
    return toResponse(
      { scope: 'project', workspaceId, projectId, projectIdFilter: null, filters, timeZone, today },
      emptyCalendarData(),
    );
  }

  const data = await loadCalendarData([projectId], filters);
  return toResponse(
    { scope: 'project', workspaceId, projectId, projectIdFilter: null, filters, timeZone, today },
    data,
  );
}

export async function getWorkspaceCalendar(
  workspaceId: string,
  actorUserId: string,
  query: WorkspaceCalendarQueryInput,
): Promise<CalendarResponseDto> {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  const { timeZone, today } = await resolveActorToday(actorUserId);
  const filters: CalendarFilters = { ...query };

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { archivedAt: true },
  });

  // Archived workspace: hide all related projects/tasks from calendar.
  if (!workspace || workspace.archivedAt !== null) {
    return toResponse(
      {
        scope: 'workspace',
        workspaceId,
        projectId: null,
        projectIdFilter: query.projectId ?? null,
        filters,
        timeZone,
        today,
      },
      emptyCalendarData(),
    );
  }

  const where = await buildAccessibleProjectsWhere(workspaceId, actorUserId, membership.role);
  const and: Prisma.ProjectWhereInput[] = [
    { workspaceId },
    { status: { notIn: ['ARCHIVED', 'PAUSED'] } },
    where,
  ];
  if (query.projectId) and.push({ id: query.projectId });

  const accessibleProjects = await prisma.project.findMany({
    where: { AND: and },
    select: { id: true },
  });
  const projectIds = accessibleProjects.map((row) => row.id);
  const data = await loadCalendarData(projectIds, filters);

  return toResponse(
    {
      scope: 'workspace',
      workspaceId,
      projectId: null,
      projectIdFilter: query.projectId ?? null,
      filters,
      timeZone,
      today,
    },
    data,
  );
}
