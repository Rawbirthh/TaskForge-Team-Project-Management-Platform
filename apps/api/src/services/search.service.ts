import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { todayInTimeZone } from '../lib/calendar-date.js';
import { getActiveMembership } from './membership.service.js';
import { buildAccessibleProjectsWhere } from './project-access.js';
import { escapeLikePattern } from './task.service.js';
import type {
  ProjectSearchQueryInput,
  TaskSearchQueryInput,
  WorkspaceSearchQueryInput,
} from '../schemas/search.schemas.js';

const projectSearchSelect = {
  id: true,
  workspaceId: true,
  key: true,
  name: true,
  visibility: true,
  status: true,
  updatedAt: true,
  createdAt: true,
} as const;

const taskSearchSelect = {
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
  dueDate: true,
  archivedAt: true,
  updatedAt: true,
  createdAt: true,
} as const;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateOnly(value: Date | null): string | null {
  if (value === null) return null;
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
}

function paginated<T>(items: T[], page: number, limit: number, total: number) {
  return { items, page, limit, total, hasMore: page * limit < total };
}

function projectOrderBy(
  sort: ProjectSearchQueryInput['sort'],
  direction: Prisma.SortOrder,
): Prisma.ProjectOrderByWithRelationInput[] {
  switch (sort) {
    case 'name':
      return [{ name: direction }, { id: direction }];
    case 'key':
      return [{ key: direction }, { id: direction }];
    case 'createdAt':
      return [{ createdAt: direction }, { id: direction }];
    case 'updatedAt':
      return [{ updatedAt: direction }, { id: direction }];
  }
}

function taskOrderBy(
  sort: TaskSearchQueryInput['sort'],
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

async function getAccessibleProjectIds(
  workspaceId: string,
  actorUserId: string,
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
  projectId?: string,
): Promise<string[] | null> {
  const accessWhere = await buildAccessibleProjectsWhere(workspaceId, actorUserId, workspaceRole);
  const where: Prisma.ProjectWhereInput = { AND: [{ workspaceId }, accessWhere] };
  if (projectId) where.AND = [...(where.AND as Prisma.ProjectWhereInput[]), { id: projectId }];

  const rows = await prisma.project.findMany({ where, select: { id: true } });
  if (projectId && rows.length === 0) return null;
  return rows.map((row) => row.id);
}

export async function searchProjects(
  workspaceId: string,
  actorUserId: string,
  query: ProjectSearchQueryInput,
) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  const accessWhere = await buildAccessibleProjectsWhere(workspaceId, actorUserId, membership.role);

  const and: Prisma.ProjectWhereInput[] = [{ workspaceId }, accessWhere];
  if (query.status) and.push({ status: query.status });
  if (query.visibility) and.push({ visibility: query.visibility });
  if (query.q) {
    const contains = escapeLikePattern(query.q);
    and.push({ OR: [{ key: { contains } }, { name: { contains } }] });
  }
  const where: Prisma.ProjectWhereInput = { AND: and };

  const [rows, total] = await Promise.all([
    prisma.project.findMany({
      where,
      select: projectSearchSelect,
      orderBy: projectOrderBy(query.sort, query.direction),
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.project.count({ where }),
  ]);

  return paginated(rows, query.page, query.limit, total);
}

export async function searchTasks(
  workspaceId: string,
  actorUserId: string,
  query: TaskSearchQueryInput,
) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  const accessibleProjectIds = await getAccessibleProjectIds(
    workspaceId,
    actorUserId,
    membership.role,
    query.projectId,
  );
  if (accessibleProjectIds === null) {
    return paginated([], query.page, query.limit, 0);
  }
  // No accessible projects in workspace => no task leakage.
  if (!query.projectId && accessibleProjectIds.length === 0) {
    return paginated([], query.page, query.limit, 0);
  }

  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { timeZone: true },
  });
  const referenceDate = todayInTimeZone(actor?.timeZone ?? 'UTC');
  const reference = new Date(`${referenceDate}T00:00:00.000Z`);

  const and: Prisma.TaskWhereInput[] = [{ workspaceId, projectId: { in: accessibleProjectIds } }];

  const taskState = query.taskState ?? 'ACTIVE';
  if (taskState === 'ACTIVE') and.push({ archivedAt: null });
  else if (taskState === 'ARCHIVED') and.push({ archivedAt: { not: null } });

  if (query.q) {
    const contains = escapeLikePattern(query.q);
    and.push({ OR: [{ key: { contains } }, { title: { contains } }] });
  }

  if (query.assigneeId !== undefined) {
    and.push({ assigneeId: query.assigneeId === 'UNASSIGNED' ? null : query.assigneeId });
  }
  if (query.priority) and.push({ priority: query.priority });
  if (query.statusCategory) and.push({ status: { category: query.statusCategory } });

  if (query.statusId) {
    and.push({ statusId: query.statusId, status: { projectId: query.projectId! } });
  }

  if (query.labelId) {
    and.push({ labels: { some: { labelId: query.labelId, projectId: query.projectId! } } });
  }

  if (query.due) {
    if (query.due === 'OVERDUE') and.push({ dueDate: { lt: reference } });
    else if (query.due === 'UPCOMING') and.push({ dueDate: { gte: reference } });
    else and.push({ dueDate: null });
  }

  const where: Prisma.TaskWhereInput = { AND: and };

  const [rows, total] = await Promise.all([
    prisma.task.findMany({
      where,
      select: taskSearchSelect,
      orderBy: taskOrderBy(query.sort, query.direction),
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.task.count({ where }),
  ]);

  return paginated(
    rows.map((row) => ({ ...row, dueDate: toDateOnly(row.dueDate) })),
    query.page,
    query.limit,
    total,
  );
}

export async function searchWorkspace(
  workspaceId: string,
  actorUserId: string,
  query: WorkspaceSearchQueryInput,
) {
  // Membership check once up front for clear 404 semantics.
  const membership = await getActiveMembership(workspaceId, actorUserId);
  void membership;

  const [projects, tasks] = await Promise.all([
    query.scope === 'tasks'
      ? Promise.resolve(paginated([], query.projectPage, query.projectLimit, 0))
      : searchProjects(workspaceId, actorUserId, {
          q: query.q,
          page: query.projectPage,
          limit: query.projectLimit,
          status: query.projectStatus,
          visibility: query.projectVisibility,
          sort: query.projectSort,
          direction: query.projectDirection,
        }),
    query.scope === 'projects'
      ? Promise.resolve(paginated([], query.taskPage, query.taskLimit, 0))
      : searchTasks(workspaceId, actorUserId, {
          q: query.q,
          page: query.taskPage,
          limit: query.taskLimit,
          projectId: query.projectId,
          statusId: query.statusId,
          statusCategory: query.statusCategory,
          assigneeId: query.assigneeId,
          priority: query.priority,
          labelId: query.labelId,
          due: query.due,
          taskState: query.taskState,
          sort: query.taskSort,
          direction: query.taskDirection,
        }),
  ]);

  return {
    query: { q: query.q ?? null, scope: query.scope },
    projects,
    tasks,
  };
}
