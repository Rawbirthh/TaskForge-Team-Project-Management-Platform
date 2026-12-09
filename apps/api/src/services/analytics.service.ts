import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { todayInTimeZone } from '../lib/calendar-date.js';
import { getActiveMembership } from './membership.service.js';
import { buildAccessibleProjectsWhere, resolveProjectAccess } from './project-access.js';
import type {
  AnalyticsRangeQueryInput,
  WorkspaceAnalyticsSummaryQueryInput,
} from '../schemas/analytics.schemas.js';

const MAX_DAYS = 90;
const DEFAULT_DAYS = 30;

function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(dateOnly: string, days: number): string {
  const d = parseDateOnly(dateOnly);
  d.setUTCDate(d.getUTCDate() + days);
  return formatDateOnly(d);
}

function daysBetweenInclusive(from: string, to: string): number {
  const a = parseDateOnly(from).getTime();
  const b = parseDateOnly(to).getTime();
  return Math.floor((b - a) / 86400000) + 1;
}

function enumerateDays(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  while (cur <= to) {
    out.push(cur);
    if (cur === to) break;
    cur = addDays(cur, 1);
    if (out.length > MAX_DAYS) break;
  }
  return out;
}

async function getActorTimeZone(actorUserId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  return user?.timeZone ?? 'UTC';
}

async function resolveRange(actorUserId: string, query: AnalyticsRangeQueryInput) {
  const timezone = await getActorTimeZone(actorUserId);
  const today = todayInTimeZone(timezone);
  const to = query.to ?? today;
  const from = query.from ?? addDays(to, -(DEFAULT_DAYS - 1));
  const days = daysBetweenInclusive(from, to);
  if (days < 1 || days > MAX_DAYS) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid analytics date range', [
      { path: 'from', message: 'Date range must be between 1 and 90 days' },
    ]);
  }
  return { from, to, days, timezone, today };
}

function utcRange(from: string, to: string) {
  return {
    start: new Date(`${from}T00:00:00.000Z`),
    endExclusive: new Date(`${addDays(to, 1)}T00:00:00.000Z`),
  };
}

type CountRow = { count: bigint | number };
type DateCountRow = { day: Date | string; count: bigint | number };
type AssigneeRow = {
  assigneeId: string | null;
  displayName: string | null;
  activeTaskCount: bigint | number;
  estimatedTaskCount: bigint | number;
  estimateTotal: bigint | number | null;
};

function toNumber(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === 'bigint' ? Number(value) : value;
}

function dayKey(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export async function getProjectAnalytics(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  query: AnalyticsRangeQueryInput,
) {
  await resolveProjectAccess(workspaceId, projectId, actorUserId);
  const range = await resolveRange(actorUserId, query);
  const { start, endExclusive } = utcRange(range.from, range.to);
  const days = enumerateDays(range.from, range.to);
  const todayDate = range.today;

  const statuses = await prisma.projectWorkflowStatus.findMany({
    where: { projectId, project: { workspaceId } },
    select: { id: true, key: true, name: true, category: true, color: true, position: true },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  });
  const statusById = new Map(statuses.map((s) => [s.id, s]));
  const doneStatusIds = statuses.filter((s) => s.category === 'DONE').map((s) => s.id);

  const grouped = await prisma.task.groupBy({
    by: ['statusId'],
    where: { workspaceId, projectId, archivedAt: null },
    _count: { _all: true },
  });
  const countsByStatus = new Map(grouped.map((g) => [g.statusId, g._count._all]));
  const statusDistribution = statuses.map((s) => ({
    statusId: s.id,
    key: s.key,
    name: s.name,
    category: s.category,
    color: s.color,
    position: s.position,
    count: countsByStatus.get(s.id) ?? 0,
  }));
  // Include orphaned counts only if status was deleted from config (defensive; shouldn't happen)
  for (const g of grouped) {
    if (!statusById.has(g.statusId)) {
      statusDistribution.push({
        statusId: g.statusId,
        key: 'unknown',
        name: 'Unknown',
        category: 'TODO' as const,
        color: null,
        position: 9999,
        count: g._count._all,
      });
    }
  }
  const totalTasks = statusDistribution.reduce((sum, s) => sum + s.count, 0);

  const createdRows = await prisma.$queryRaw<DateCountRow[]>`
    SELECT DATE(created_at) AS day, COUNT(*) AS count
    FROM tasks
    WHERE workspace_id = ${workspaceId}
      AND project_id = ${projectId}
      AND created_at >= ${start}
      AND created_at < ${endExclusive}
    GROUP BY DATE(created_at)
  `;
  const createdMap = new Map(createdRows.map((r) => [dayKey(r.day), toNumber(r.count)]));

  let completedMap = new Map<string, number>();
  if (doneStatusIds.length > 0) {
    const completedRows = await prisma.$queryRaw<DateCountRow[]>`
      SELECT DATE(first_done_at) AS day, COUNT(*) AS count
      FROM (
        SELECT ta.task_id, MIN(ta.created_at) AS first_done_at
        FROM task_activities ta
        INNER JOIN tasks t ON t.id = ta.task_id
        WHERE ta.workspace_id = ${workspaceId}
          AND ta.project_id = ${projectId}
          AND ta.event_type = 'TASK_STATUS_CHANGED'
          AND ta.created_at >= ${start}
          AND ta.created_at < ${endExclusive}
          AND t.workspace_id = ${workspaceId}
          AND t.project_id = ${projectId}
          AND JSON_UNQUOTE(JSON_EXTRACT(ta.metadata, '$.toStatusId')) IN (${Prisma.join(doneStatusIds)})
        GROUP BY ta.task_id
      ) done_tasks
      GROUP BY DATE(first_done_at)
    `;
    completedMap = new Map(completedRows.map((r) => [dayKey(r.day), toNumber(r.count)]));
  }
  const anyHistory = await prisma.taskActivity.findFirst({
    where: { workspaceId, projectId, eventType: 'TASK_STATUS_CHANGED' },
    select: { id: true },
  });
  const historyAvailable = Boolean(anyHistory);

  const series = days.map((date) => ({
    date,
    createdCount: createdMap.get(date) ?? 0,
    completedCount: completedMap.get(date) ?? 0,
  }));

  const doneIdsForOverdue = doneStatusIds.length > 0 ? doneStatusIds : ['__none__'];
  const overdueRows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*) AS count
    FROM tasks t
    WHERE t.workspace_id = ${workspaceId}
      AND t.project_id = ${projectId}
      AND t.archived_at IS NULL
      AND t.due_date IS NOT NULL
      AND t.due_date < ${todayDate}
      AND t.status_id NOT IN (${Prisma.join(doneIdsForOverdue)})
  `;
  const overdueCount = toNumber(overdueRows[0]?.count ?? 0);

  const dueTrendRows = await prisma.$queryRaw<
    Array<{
      day: Date | string;
      dueCount: bigint | number;
      openCount: bigint | number;
      doneCount: bigint | number;
    }>
  >`
    SELECT DATE(t.due_date) AS day,
      COUNT(*) AS dueCount,
      SUM(CASE WHEN t.status_id IN (${Prisma.join(doneIdsForOverdue)}) THEN 0 ELSE 1 END) AS openCount,
      SUM(CASE WHEN t.status_id IN (${Prisma.join(doneIdsForOverdue)}) THEN 1 ELSE 0 END) AS doneCount
    FROM tasks t
    WHERE t.workspace_id = ${workspaceId}
      AND t.project_id = ${projectId}
      AND t.archived_at IS NULL
      AND t.due_date IS NOT NULL
      AND t.due_date >= ${range.from}
      AND t.due_date <= ${range.to}
    GROUP BY DATE(t.due_date)
  `;
  const dueMap = new Map(
    dueTrendRows.map((r) => [
      dayKey(r.day),
      {
        dueCount: toNumber(r.dueCount),
        openCount: toNumber(r.openCount),
        doneCount: toNumber(r.doneCount),
      },
    ]),
  );
  const dueDateTrendSeries = days.map((date) => ({
    date,
    dueCount: dueMap.get(date)?.dueCount ?? 0,
    openCount: dueMap.get(date)?.openCount ?? 0,
    doneCount: dueMap.get(date)?.doneCount ?? 0,
  }));

  const workloadRows = await prisma.$queryRaw<AssigneeRow[]>`
    SELECT t.assignee_id AS assigneeId,
      u.display_name AS displayName,
      COUNT(*) AS activeTaskCount,
      SUM(CASE WHEN t.estimate IS NULL THEN 0 ELSE 1 END) AS estimatedTaskCount,
      COALESCE(SUM(t.estimate), 0) AS estimateTotal
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assignee_id
    WHERE t.workspace_id = ${workspaceId}
      AND t.project_id = ${projectId}
      AND t.archived_at IS NULL
      AND t.status_id NOT IN (${Prisma.join(doneIdsForOverdue)})
    GROUP BY t.assignee_id, u.display_name
    ORDER BY activeTaskCount DESC, u.display_name ASC
  `;

  const assignees: Array<{
    assignee: { id: string; displayName: string };
    activeTaskCount: number;
    estimatedTaskCount: number;
    estimateTotal: number;
  }> = [];
  let unassigned = { activeTaskCount: 0, estimateTotal: 0 };
  for (const row of workloadRows) {
    const activeTaskCount = toNumber(row.activeTaskCount);
    const estimateTotal = toNumber(row.estimateTotal);
    if (!row.assigneeId) {
      unassigned = { activeTaskCount, estimateTotal };
      continue;
    }
    assignees.push({
      assignee: { id: row.assigneeId, displayName: row.displayName ?? 'Unknown user' },
      activeTaskCount,
      estimatedTaskCount: toNumber(row.estimatedTaskCount),
      estimateTotal,
    });
  }

  let cycleTime = {
    leadTimeDaysAvg: null as number | null,
    cycleTimeDaysAvg: null as number | null,
    completedSampleCount: 0,
    cycleSampleCount: 0,
  };
  if (doneStatusIds.length > 0) {
    const leadRows = await prisma.$queryRaw<
      Array<{ avgDays: number | null; sampleCount: bigint | number }>
    >`
      SELECT AVG(TIMESTAMPDIFF(SECOND, t.created_at, d.first_done_at)) / 86400 AS avgDays,
             COUNT(*) AS sampleCount
      FROM tasks t
      INNER JOIN (
        SELECT ta.task_id, MIN(ta.created_at) AS first_done_at
        FROM task_activities ta
        WHERE ta.workspace_id = ${workspaceId}
          AND ta.project_id = ${projectId}
          AND ta.event_type = 'TASK_STATUS_CHANGED'
          AND JSON_UNQUOTE(JSON_EXTRACT(ta.metadata, '$.toStatusId')) IN (${Prisma.join(doneStatusIds)})
        GROUP BY ta.task_id
      ) d ON d.task_id = t.id
      WHERE t.workspace_id = ${workspaceId}
        AND t.project_id = ${projectId}
        AND d.first_done_at >= ${start}
        AND d.first_done_at < ${endExclusive}
    `;

    const cycleRows = await prisma.$queryRaw<
      Array<{ avgDays: number | null; sampleCount: bigint | number }>
    >`
      SELECT AVG(TIMESTAMPDIFF(SECOND, s.first_started_at, d.first_done_at)) / 86400 AS avgDays,
             COUNT(*) AS sampleCount
      FROM tasks t
      INNER JOIN (
        SELECT ta.task_id, MIN(ta.created_at) AS first_done_at
        FROM task_activities ta
        WHERE ta.workspace_id = ${workspaceId}
          AND ta.project_id = ${projectId}
          AND ta.event_type = 'TASK_STATUS_CHANGED'
          AND JSON_UNQUOTE(JSON_EXTRACT(ta.metadata, '$.toStatusId')) IN (${Prisma.join(doneStatusIds)})
        GROUP BY ta.task_id
      ) d ON d.task_id = t.id
      INNER JOIN (
        SELECT ta.task_id, MIN(ta.created_at) AS first_started_at
        FROM task_activities ta
        WHERE ta.workspace_id = ${workspaceId}
          AND ta.project_id = ${projectId}
          AND ta.event_type = 'TASK_STATUS_CHANGED'
          AND JSON_UNQUOTE(JSON_EXTRACT(ta.metadata, '$.toStatusId')) IN (
            SELECT id FROM project_workflow_statuses WHERE project_id = ${projectId} AND category = 'IN_PROGRESS'
          )
        GROUP BY ta.task_id
      ) s ON s.task_id = t.id AND s.first_started_at <= d.first_done_at
      WHERE t.workspace_id = ${workspaceId}
        AND t.project_id = ${projectId}
        AND d.first_done_at >= ${start}
        AND d.first_done_at < ${endExclusive}
    `;

    const lead = leadRows[0];
    const cycle = cycleRows[0];
    cycleTime = {
      leadTimeDaysAvg:
        lead?.avgDays === null || lead?.avgDays === undefined
          ? null
          : Number(Number(lead.avgDays).toFixed(1)),
      cycleTimeDaysAvg:
        cycle?.avgDays === null || cycle?.avgDays === undefined
          ? null
          : Number(Number(cycle.avgDays).toFixed(1)),
      completedSampleCount: toNumber(lead?.sampleCount ?? 0),
      cycleSampleCount: toNumber(cycle?.sampleCount ?? 0),
    };
  }

  return {
    workspaceId,
    projectId,
    range: { from: range.from, to: range.to, timezone: range.timezone, days: range.days },
    definitions: {
      statusDistribution: 'Non-archived tasks grouped by current workflow status.',
      createdVsCompleted:
        'Created uses task.createdAt; completed uses first task status-history transition to a DONE-category status in range (deduped per task).',
      overdue:
        'Non-archived task with dueDate before today in actor timezone and current status category not DONE.',
      workload:
        'Active non-archived tasks not in DONE category; estimates summed from existing integer estimate field.',
    },
    statusDistribution: { totalTasks, statuses: statusDistribution },
    createdVsCompleted: {
      basis: 'status_history' as const,
      historyAvailable,
      series,
    },
    overdue: { count: overdueCount, asOfDate: range.today },
    dueDateTrend: { series: dueDateTrendSeries },
    workload: {
      assignees,
      unassigned,
      estimateUnit: 'POINTS' as const,
    },
    cycleTime,
  };
}
export async function getWorkspaceAnalyticsSummary(
  workspaceId: string,
  actorUserId: string,
  query: WorkspaceAnalyticsSummaryQueryInput,
) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  if (membership.role === 'GUEST') {
    throw new AppError(
      403,
      'WORKSPACE_ANALYTICS_FORBIDDEN',
      'Guests cannot access workspace analytics summary',
    );
  }

  const range = await resolveRange(actorUserId, query);
  const { start, endExclusive } = utcRange(range.from, range.to);
  const todayDate = range.today;

  const accessWhere = await buildAccessibleProjectsWhere(workspaceId, actorUserId, membership.role);
  const accessibleProjects = await prisma.project.findMany({
    where: { AND: [{ workspaceId }, accessWhere] },
    select: { id: true, key: true, name: true, status: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const projectIds = accessibleProjects.map((p) => p.id);
  const total = projectIds.length;
  if (projectIds.length === 0) {
    return {
      workspaceId,
      range: { from: range.from, to: range.to, timezone: range.timezone, days: range.days },
      totals: {
        accessibleProjectCount: 0,
        activeTaskCount: 0,
        overdueTaskCount: 0,
        completedInRangeCount: 0,
        createdInRangeCount: 0,
      },
      items: [],
      page: query.page,
      limit: query.limit,
      total: 0,
    };
  }

  const doneStatuses = await prisma.projectWorkflowStatus.findMany({
    where: { projectId: { in: projectIds }, category: 'DONE' },
    select: { id: true, projectId: true },
  });
  const doneIds = doneStatuses.map((s) => s.id);
  const doneIdsForSql = doneIds.length > 0 ? doneIds : ['__none__'];

  const activeRows = await prisma.$queryRaw<Array<{ projectId: string; count: bigint | number }>>`
    SELECT t.project_id AS projectId, COUNT(*) AS count
    FROM tasks t
    WHERE t.workspace_id = ${workspaceId}
      AND t.project_id IN (${Prisma.join(projectIds)})
      AND t.archived_at IS NULL
      AND t.status_id NOT IN (${Prisma.join(doneIdsForSql)})
    GROUP BY t.project_id
  `;
  const overdueRows = await prisma.$queryRaw<Array<{ projectId: string; count: bigint | number }>>`
    SELECT t.project_id AS projectId, COUNT(*) AS count
    FROM tasks t
    WHERE t.workspace_id = ${workspaceId}
      AND t.project_id IN (${Prisma.join(projectIds)})
      AND t.archived_at IS NULL
      AND t.due_date IS NOT NULL
      AND t.due_date < ${todayDate}
      AND t.status_id NOT IN (${Prisma.join(doneIdsForSql)})
    GROUP BY t.project_id
  `;
  const createdRows = await prisma.$queryRaw<Array<{ projectId: string; count: bigint | number }>>`
    SELECT t.project_id AS projectId, COUNT(*) AS count
    FROM tasks t
    WHERE t.workspace_id = ${workspaceId}
      AND t.project_id IN (${Prisma.join(projectIds)})
      AND t.created_at >= ${start}
      AND t.created_at < ${endExclusive}
    GROUP BY t.project_id
  `;
  const completedRows =
    doneIds.length === 0
      ? []
      : await prisma.$queryRaw<Array<{ projectId: string; count: bigint | number }>>`
    SELECT projectId, COUNT(*) AS count FROM (
      SELECT t.project_id AS projectId, ta.task_id
      FROM task_activities ta
      INNER JOIN tasks t ON t.id = ta.task_id
      WHERE ta.workspace_id = ${workspaceId}
        AND ta.project_id IN (${Prisma.join(projectIds)})
        AND ta.event_type = 'TASK_STATUS_CHANGED'
        AND ta.created_at >= ${start}
        AND ta.created_at < ${endExclusive}
        AND t.workspace_id = ${workspaceId}
        AND t.project_id IN (${Prisma.join(projectIds)})
        AND JSON_UNQUOTE(JSON_EXTRACT(ta.metadata, '$.toStatusId')) IN (${Prisma.join(doneIds)})
      GROUP BY t.project_id, ta.task_id
    ) done_tasks
    GROUP BY projectId
  `;

  const mapCount = (rows: Array<{ projectId: string; count: bigint | number }>) =>
    new Map(rows.map((r) => [r.projectId, toNumber(r.count)]));
  const activeMap = mapCount(activeRows);
  const overdueMap = mapCount(overdueRows);
  const createdMap = mapCount(createdRows);
  const completedMap = mapCount(completedRows);

  const itemsAll = accessibleProjects.map((p) => ({
    project: { id: p.id, key: p.key, name: p.name, status: p.status },
    activeTaskCount: activeMap.get(p.id) ?? 0,
    overdueTaskCount: overdueMap.get(p.id) ?? 0,
    completedInRangeCount: completedMap.get(p.id) ?? 0,
    createdInRangeCount: createdMap.get(p.id) ?? 0,
  }));

  const dir = query.direction ?? (query.sort === 'name' ? 'asc' : 'desc');
  const mult = dir === 'asc' ? 1 : -1;
  itemsAll.sort((a, b) => {
    const cmp = (() => {
      switch (query.sort) {
        case 'name':
          return (
            a.project.name.localeCompare(b.project.name) ||
            a.project.key.localeCompare(b.project.key)
          );
        case 'activeTasks':
          return (
            a.activeTaskCount - b.activeTaskCount || a.project.name.localeCompare(b.project.name)
          );
        case 'completedInRange':
          return (
            a.completedInRangeCount - b.completedInRangeCount ||
            a.project.name.localeCompare(b.project.name)
          );
        case 'overdue':
        default:
          return (
            a.overdueTaskCount - b.overdueTaskCount ||
            a.activeTaskCount - b.activeTaskCount ||
            a.project.name.localeCompare(b.project.name)
          );
      }
    })();
    return cmp * mult || a.project.id.localeCompare(b.project.id);
  });

  const page = query.page;
  const limit = query.limit;
  const startIdx = (page - 1) * limit;
  const items = itemsAll.slice(startIdx, startIdx + limit);
  const totals = itemsAll.reduce(
    (acc, item) => {
      acc.activeTaskCount += item.activeTaskCount;
      acc.overdueTaskCount += item.overdueTaskCount;
      acc.completedInRangeCount += item.completedInRangeCount;
      acc.createdInRangeCount += item.createdInRangeCount;
      return acc;
    },
    {
      accessibleProjectCount: total,
      activeTaskCount: 0,
      overdueTaskCount: 0,
      completedInRangeCount: 0,
      createdInRangeCount: 0,
    },
  );

  return {
    workspaceId,
    range: { from: range.from, to: range.to, timezone: range.timezone, days: range.days },
    totals,
    items,
    page,
    limit,
    total,
  };
}
