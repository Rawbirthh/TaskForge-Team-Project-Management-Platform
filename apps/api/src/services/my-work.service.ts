import type { Prisma, WorkflowStatusCategory } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { todayInTimeZone } from '../lib/calendar-date.js';
import { getActiveMembership } from './membership.service.js';
import { buildAccessibleProjectsWhere } from './project-access.js';
import type { MyWorkTasksQueryInput } from '../schemas/my-work.schemas.js';

const DUE_SOON_WINDOW_DAYS = 7;

const myWorkSelect = {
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
  estimate: true,
  labels: { select: { label: { select: { id: true, name: true, color: true } } } },
  parentTaskId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  createdByUserId: true,
  watchers: { where: {}, select: { id: true }, take: 1 },
} as const;

export type MyWorkDueState = 'NONE' | 'OVERDUE' | 'DUE_SOON';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateOnly(value: Date | null): string | null {
  if (value === null) return null;
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
}

function addDays(dateOnly: string, days: number): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function toDateFilterValue(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function resolveView(query: MyWorkTasksQueryInput): {
  statusCategory: WorkflowStatusCategory | undefined;
  due: 'OVERDUE' | 'DUE_SOON' | 'NONE' | undefined;
  sort: MyWorkTasksQueryInput['sort'];
  direction: MyWorkTasksQueryInput['direction'];
} {
  let statusCategory = query.statusCategory;
  let due = query.due;
  let sort = query.sort;
  let direction = query.direction;

  switch (query.view) {
    case 'COMPLETED':
      statusCategory = 'DONE';
      break;
    case 'OVERDUE':
      due = 'OVERDUE';
      break;
    case 'DUE_SOON':
      due = 'DUE_SOON';
      break;
    case 'RECENT':
      sort = 'updatedAt';
      direction = 'desc';
      break;
    case 'ACTIVE':
    default:
      break;
  }

  return { statusCategory, due, sort, direction };
}

function dueStateFor(
  dueDate: Date | null,
  statusCategory: WorkflowStatusCategory,
  archivedAt: Date | null,
  today: string,
  dueSoonEnd: string,
): MyWorkDueState {
  if (dueDate === null || archivedAt !== null || statusCategory === 'DONE') return 'NONE';
  const value = toDateOnly(dueDate);
  if (!value) return 'NONE';
  if (value < today) return 'OVERDUE';
  if (value <= dueSoonEnd) return 'DUE_SOON';
  return 'NONE';
}

function orderBy(
  sort: MyWorkTasksQueryInput['sort'],
  direction: Prisma.SortOrder,
): Prisma.TaskOrderByWithRelationInput[] {
  switch (sort) {
    case 'updatedAt':
      return [{ updatedAt: direction }, { id: 'asc' }];
    case 'createdAt':
      return [{ createdAt: direction }, { id: 'asc' }];
    case 'priority':
      return [{ priority: direction }, { updatedAt: 'desc' }, { id: 'asc' }];
    case 'key':
      return [{ key: direction }, { id: 'asc' }];
    case 'project':
      return [{ project: { key: direction } }, { key: direction }, { id: 'asc' }];
    case 'dueDate':
    default:
      // Null due dates sort last in MariaDB in practice for ASC; keep deterministic tiebreakers.
      return [{ dueDate: direction }, { updatedAt: 'desc' }, { id: 'asc' }];
  }
}

async function getAccessibleProjectIds(
  workspaceId: string,
  actorUserId: string,
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
  projectId?: string,
): Promise<string[] | null> {
  const accessWhere = await buildAccessibleProjectsWhere(workspaceId, actorUserId, workspaceRole);
  const and: Prisma.ProjectWhereInput[] = [{ workspaceId }, accessWhere];
  if (projectId) and.push({ id: projectId });
  const rows = await prisma.project.findMany({
    where: { AND: and },
    select: { id: true },
  });
  if (projectId && rows.length === 0) return null;
  return rows.map((row) => row.id);
}

export async function listMyWorkTasks(
  workspaceId: string,
  actorUserId: string,
  query: MyWorkTasksQueryInput,
) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  const accessibleProjectIds = await getAccessibleProjectIds(
    workspaceId,
    actorUserId,
    membership.role,
    query.projectId,
  );

  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  const today = todayInTimeZone(actor?.timeZone ?? 'UTC');
  const dueSoonEnd = addDays(today, DUE_SOON_WINDOW_DAYS);

  const { statusCategory, due, sort, direction } = resolveView(query);

  const baseAnd: Prisma.TaskWhereInput[] = [
    { workspaceId },
    { projectId: { in: accessibleProjectIds ?? [] } },
  ];

  if (query.archived === 'ACTIVE') baseAnd.push({ archivedAt: null });
  else if (query.archived === 'ARCHIVED') baseAnd.push({ archivedAt: { not: null } });

  if (query.scope === 'ASSIGNED') baseAnd.push({ assigneeId: actorUserId });
  else if (query.scope === 'CREATED') baseAnd.push({ createdByUserId: actorUserId });
  else {
    baseAnd.push({ watchers: { some: { userId: actorUserId, workspaceId } } });
  }

  if (statusCategory) {
    baseAnd.push({ status: { category: statusCategory } });
  }

  if (due === 'OVERDUE') {
    baseAnd.push({ archivedAt: null });
    baseAnd.push({ status: { category: { not: 'DONE' } } });
    baseAnd.push({ dueDate: { lt: toDateFilterValue(today) } });
  } else if (due === 'DUE_SOON') {
    baseAnd.push({ archivedAt: null });
    baseAnd.push({ status: { category: { not: 'DONE' } } });
    baseAnd.push({
      dueDate: {
        gte: toDateFilterValue(today),
        lte: toDateFilterValue(dueSoonEnd),
      },
    });
  } else if (due === 'NONE') {
    baseAnd.push({ dueDate: null });
  }

  const where: Prisma.TaskWhereInput = { AND: baseAnd };

  // Summary counts are scoped to same actor scope + access + ACTIVE non-archived baseline.
  const summaryBase: Prisma.TaskWhereInput[] = [
    { workspaceId },
    { projectId: { in: accessibleProjectIds ?? [] } },
    { archivedAt: null },
    { status: { category: { not: 'DONE' } } },
  ];
  if (query.scope === 'ASSIGNED') summaryBase.push({ assigneeId: actorUserId });
  else if (query.scope === 'CREATED') summaryBase.push({ createdByUserId: actorUserId });
  else summaryBase.push({ watchers: { some: { userId: actorUserId, workspaceId } } });

  const overdueWhere: Prisma.TaskWhereInput = {
    AND: [...summaryBase, { dueDate: { lt: toDateFilterValue(today) } }],
  };
  const dueSoonWhere: Prisma.TaskWhereInput = {
    AND: [
      ...summaryBase,
      { dueDate: { gte: toDateFilterValue(today), lte: toDateFilterValue(dueSoonEnd) } },
    ],
  };

  if (accessibleProjectIds === null) {
    return {
      items: [],
      page: query.page,
      limit: query.limit,
      total: 0,
      hasMore: false,
      summary: { scope: query.scope, overdueCount: 0, dueSoonCount: 0 },
    };
  }

  const select = {
    ...myWorkSelect,
    watchers: { where: { userId: actorUserId }, select: { id: true }, take: 1 },
  } as const;

  const [rows, total, overdueCount, dueSoonCount] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy: orderBy(sort, direction),
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select,
    }),
    prisma.task.count({ where }),
    prisma.task.count({ where: overdueWhere }),
    prisma.task.count({ where: dueSoonWhere }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      projectId: row.projectId,
      project: row.project,
      key: row.key,
      title: row.title,
      statusId: row.statusId,
      status: row.status,
      assigneeId: row.assigneeId,
      assignee: row.assignee,
      priority: row.priority,
      startDate: toDateOnly(row.startDate),
      dueDate: toDateOnly(row.dueDate),
      estimate: row.estimate,
      labels: row.labels.map((l) => l.label),
      parentTaskId: row.parentTaskId,
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      isWatching: row.watchers.length > 0,
      isAssignedToMe: row.assigneeId === actorUserId,
      isCreatedByMe: row.createdByUserId === actorUserId,
      dueState: dueStateFor(row.dueDate, row.status.category, row.archivedAt, today, dueSoonEnd),
    })),
    page: query.page,
    limit: query.limit,
    total,
    hasMore: query.page * query.limit < total,
    summary: { scope: query.scope, overdueCount, dueSoonCount },
  };
}
