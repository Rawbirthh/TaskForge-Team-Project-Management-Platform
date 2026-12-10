import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { todayInTimeZone } from '../src/lib/calendar-date.js';

const app = createApp();
const PASSWORD = 'password123456';

type TaskDto = {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description?: string | null;
  statusId: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  assigneeId: string | null;
  startDate: string | null;
  dueDate: string | null;
  createdBy: { id: string; displayName: string };
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type TaskListResponse = {
  items: TaskDto[];
  page: number;
  limit: number;
  total: number;
};

type StatusDto = { id: string; key: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE' };

async function cleanup(): Promise<void> {
  // Self-referential FK (parent_task_id) requires deleting child tasks first.
  await prisma.taskAttachment.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
  await prisma.task.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectWorkflowStatus.deleteMany();
  await prisma.projectMembership.deleteMany();
  await prisma.project.deleteMany();
  await prisma.workspaceInvitation.deleteMany();
  await prisma.workspaceMembership.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.session.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.emailVerificationToken.deleteMany();
  await prisma.emailChangeToken.deleteMany();
  await prisma.user.deleteMany();
}

beforeAll(async () => {
  await cleanup();
});
afterEach(async () => {
  await cleanup();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function register(email: string) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName: 'List User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string },
  };
}

async function createWorkspace(accessToken: string, name = 'WS') {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string };
}

async function createProject(
  accessToken: string,
  workspaceId: string,
  overrides: Record<string, unknown> = {},
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key: 'ALPHA', name: 'Alpha', ...overrides });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; key: string };
}

async function statuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as StatusDto[];
}

async function createLabel(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  name: string,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/labels`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.label as { id: string };
}

async function makeTask(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  body: Record<string, unknown> = {},
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'A task', ...body });
  expect(response.status).toBe(201);
  return response.body.data.task as TaskDto;
}

function listRequest(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  query: Record<string, string | number> = {},
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) params.set(key, String(value));
  const qs = params.toString();
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks${qs ? `?${qs}` : ''}`)
    .set('Authorization', `Bearer ${accessToken}`);
}

async function listTasks(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  query: Record<string, string | number> = {},
): Promise<TaskListResponse> {
  const response = await listRequest(accessToken, workspaceId, projectId, query);
  expect(response.status).toBe(200);
  return response.body.data as TaskListResponse;
}

async function setTimes(taskId: string, createdAt: string, updatedAt: string) {
  await prisma.$executeRaw`UPDATE tasks SET created_at = ${new Date(createdAt)}, updated_at = ${new Date(updatedAt)} WHERE id = ${taskId}`;
}

async function setTaskKey(taskId: string, key: string) {
  await prisma.$executeRaw`UPDATE tasks SET \`key\` = ${key} WHERE id = ${taskId}`;
}

async function setup() {
  const owner = await register(`f16-${Math.random().toString(36).slice(2)}@example.com`);
  const ws = await createWorkspace(owner.accessToken);
  const project = await createProject(owner.accessToken, ws.id);
  const list = await statuses(owner.accessToken, ws.id, project.id);
  return { owner, ws, project, statuses: list };
}

function expectValidationError(response: { status: number; body: { error?: { code?: string } } }) {
  expect(response.status).toBe(400);
  expect(response.body.error?.code).toBe('VALIDATION_ERROR');
}

describe('task list (Feature 16)', () => {
  it('T1: defaults to active tasks ordered by updatedAt desc without description', async () => {
    const { owner, ws, project } = await setup();
    const first = await makeTask(owner.accessToken, ws.id, project.id, { title: 'First' });
    const second = await makeTask(owner.accessToken, ws.id, project.id, { title: 'Second' });
    const archived = await makeTask(owner.accessToken, ws.id, project.id, { title: 'Archived' });
    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${archived.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    await setTimes(first.id, '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    await setTimes(second.id, '2026-01-01T00:00:00.000Z', '2026-01-03T00:00:00.000Z');

    const data = await listTasks(owner.accessToken, ws.id, project.id);
    expect(data.items.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(data.items[0]).not.toHaveProperty('description');
    expect(data.page).toBe(1);
    expect(data.limit).toBe(20);
    expect(data.total).toBe(2);
  });

  it('T2/T17: paginates with a stable total and bounded page size', async () => {
    const { owner, ws, project } = await setup();
    for (let i = 0; i < 3; i += 1) {
      await makeTask(owner.accessToken, ws.id, project.id, { title: `Task ${i}` });
    }

    const first = await listTasks(owner.accessToken, ws.id, project.id, { limit: 2, page: 1 });
    const second = await listTasks(owner.accessToken, ws.id, project.id, { limit: 2, page: 2 });
    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);

    const beyond = await listTasks(owner.accessToken, ws.id, project.id, { limit: 2, page: 3 });
    expect(beyond.items).toHaveLength(0);
    expect(beyond.total).toBe(3);
  });

  it('T3: rejects invalid query values with a sanitized 400', async () => {
    const { owner, ws, project } = await setup();
    const invalidQueries: Record<string, string | number>[] = [
      { page: 0 },
      { page: 1001 },
      { page: 'abc' },
      { limit: 0 },
      { limit: 51 },
      { priority: 'CRITICAL' },
      { due: 'LATER' },
      { archived: 'GONE' },
      { sort: 'title' },
      { direction: 'sideways' },
      { q: 'x'.repeat(101) },
    ];
    for (const query of invalidQueries) {
      const response = await listRequest(owner.accessToken, ws.id, project.id, query);
      expectValidationError(response);
      expect(response.body.error).not.toHaveProperty('stack');
    }
  });

  it('T4/T19: requires authentication', async () => {
    const { ws, project } = await setup();
    const response = await request(app).get(
      `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`,
    );
    expect(response.status).toBe(401);
  });

  it('T5/T20: wrong workspace, unknown and cross-tenant projects are opaque 404s', async () => {
    const { owner, ws, project } = await setup();
    await makeTask(owner.accessToken, ws.id, project.id);

    const unknown = await listRequest(owner.accessToken, ws.id, 'guessed-project');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('PROJECT_NOT_FOUND');

    const other = await register('f16-cross@example.com');
    const otherWs = await createWorkspace(other.accessToken, 'Other WS');
    const cross = await listRequest(other.accessToken, otherWs.id, project.id);
    expect(cross.status).toBe(404);
    expect(cross.body.error.code).toBe('PROJECT_NOT_FOUND');

    const mismatched = await listRequest(other.accessToken, ws.id, project.id);
    expect(mismatched.status).toBe(404);
  });

  it('T6: readers can list while guests without access get 404', async () => {
    const { owner, ws, project } = await setup();
    await makeTask(owner.accessToken, ws.id, project.id);

    const viewer = await register('f16-viewer@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: viewer.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await prisma.projectMembership.create({
      data: { projectId: project.id, userId: viewer.user.id, role: 'VIEWER', status: 'ACTIVE' },
    });
    expect((await listTasks(viewer.accessToken, ws.id, project.id)).total).toBe(1);

    const guest = await register('f16-guest@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: guest.user.id, role: 'GUEST', status: 'ACTIVE' },
    });
    await prisma.projectMembership.create({
      data: { projectId: project.id, userId: guest.user.id, role: 'VIEWER', status: 'ACTIVE' },
    });
    expect((await listTasks(guest.accessToken, ws.id, project.id)).total).toBe(1);

    const noAccessGuest = await register('f16-guest-none@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: noAccessGuest.user.id, role: 'GUEST', status: 'ACTIVE' },
    });
    const denied = await listRequest(noAccessGuest.accessToken, ws.id, project.id);
    expect(denied.status).toBe(404);
  });

  it('T7: archived projects remain readable', async () => {
    const { owner, ws, project } = await setup();
    await makeTask(owner.accessToken, ws.id, project.id);
    const archive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archive.status).toBe(200);

    const data = await listTasks(owner.accessToken, ws.id, project.id);
    expect(data.total).toBe(1);
  });

  it('T8: archived scope selects active, archived, or all tasks', async () => {
    const { owner, ws, project } = await setup();
    const active = await makeTask(owner.accessToken, ws.id, project.id, { title: 'Active' });
    const archived = await makeTask(owner.accessToken, ws.id, project.id, { title: 'Archived' });
    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${archived.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    expect((await listTasks(owner.accessToken, ws.id, project.id)).items.map((i) => i.id)).toEqual([
      active.id,
    ]);
    const archivedOnly = await listTasks(owner.accessToken, ws.id, project.id, {
      archived: 'ARCHIVED',
    });
    expect(archivedOnly.items.map((i) => i.id)).toEqual([archived.id]);
    expect(archivedOnly.items[0]!.archivedAt).not.toBeNull();
    const all = await listTasks(owner.accessToken, ws.id, project.id, { archived: 'ALL' });
    expect(all.total).toBe(2);
  });

  it('T9: searches key/title substrings and treats LIKE metacharacters literally', async () => {
    const { owner, ws, project } = await setup();
    const login = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Fix login redirect',
    });
    const percent = await makeTask(owner.accessToken, ws.id, project.id, {
      title: '100% complete',
    });
    await makeTask(owner.accessToken, ws.id, project.id, { title: 'Unrelated work' });

    const byTitle = await listTasks(owner.accessToken, ws.id, project.id, { q: 'login' });
    expect(byTitle.items.map((i) => i.id)).toEqual([login.id]);

    const byKey = await listTasks(owner.accessToken, ws.id, project.id, {
      q: login.key.toLowerCase(),
    });
    expect(byKey.items.map((i) => i.id)).toEqual([login.id]);

    const literalPercent = await listTasks(owner.accessToken, ws.id, project.id, { q: '%' });
    expect(literalPercent.items.map((i) => i.id)).toEqual([percent.id]);
    expect(literalPercent.total).toBe(1);
  });

  it('T10/T11: filters by status, assignee, priority, label and due date; combines them', async () => {
    const { owner, ws, project, statuses: list } = await setup();
    const inProgress = list.find((status) => status.key === 'IN_PROGRESS')!;
    const label = await createLabel(owner.accessToken, ws.id, project.id, 'backend');

    const a = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'A',
      priority: 'HIGH',
      assigneeId: owner.user.id,
      statusId: inProgress.id,
      labelIds: [label.id],
      dueDate: '2000-01-01',
    });
    const b = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'B',
      priority: 'LOW',
      dueDate: '2999-01-01',
    });
    const c = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'C',
      priority: 'HIGH',
    });

    const ids = (items: TaskDto[]) => items.map((item) => item.id).sort();
    expect(
      ids((await listTasks(owner.accessToken, ws.id, project.id, { priority: 'HIGH' })).items),
    ).toEqual(ids([a, c]));
    expect(
      ids(
        (await listTasks(owner.accessToken, ws.id, project.id, { assigneeId: owner.user.id }))
          .items,
      ),
    ).toEqual([a.id]);
    expect(
      ids(
        (await listTasks(owner.accessToken, ws.id, project.id, { assigneeId: 'UNASSIGNED' })).items,
      ),
    ).toEqual(ids([b, c]));
    expect(
      ids((await listTasks(owner.accessToken, ws.id, project.id, { labelId: label.id })).items),
    ).toEqual([a.id]);
    expect(
      ids((await listTasks(owner.accessToken, ws.id, project.id, { due: 'OVERDUE' })).items),
    ).toEqual([a.id]);
    expect(
      ids((await listTasks(owner.accessToken, ws.id, project.id, { due: 'UPCOMING' })).items),
    ).toEqual([b.id]);
    expect(
      ids((await listTasks(owner.accessToken, ws.id, project.id, { due: 'NONE' })).items),
    ).toEqual([c.id]);
    expect(
      ids(
        (await listTasks(owner.accessToken, ws.id, project.id, { statusId: inProgress.id })).items,
      ),
    ).toEqual([a.id]);

    const combined = await listTasks(owner.accessToken, ws.id, project.id, {
      priority: 'HIGH',
      assigneeId: 'UNASSIGNED',
    });
    expect(ids(combined.items)).toEqual([c.id]);

    // A second HIGH/unassigned task whose title does not match `q` proves the
    // composed query actually applies search rather than only the other filters.
    await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Unrelated',
      priority: 'HIGH',
    });

    // Search + filters + allowlisted sort + pagination compose in one query.
    const combinedQuery = await listTasks(owner.accessToken, ws.id, project.id, {
      q: 'C',
      priority: 'HIGH',
      assigneeId: 'UNASSIGNED',
      sort: 'key',
      direction: 'asc',
      page: 1,
      limit: 10,
    });
    expect(ids(combinedQuery.items)).toEqual([c.id]);
    expect(combinedQuery).toMatchObject({ page: 1, limit: 10, total: 1 });
  });

  it('T12/T13: sorts by allowlisted fields with documented semantics', async () => {
    const { owner, ws, project } = await setup();
    const one = await makeTask(owner.accessToken, ws.id, project.id, { priority: 'URGENT' });
    const two = await makeTask(owner.accessToken, ws.id, project.id, { priority: 'LOW' });
    const three = await makeTask(owner.accessToken, ws.id, project.id, { priority: 'HIGH' });

    await setTimes(one.id, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    await setTimes(two.id, '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    await setTimes(three.id, '2026-01-03T00:00:00.000Z', '2026-01-03T00:00:00.000Z');

    const byUpdated = await listTasks(owner.accessToken, ws.id, project.id, {
      sort: 'updatedAt',
      direction: 'desc',
    });
    expect(byUpdated.items.map((i) => i.id)).toEqual([three.id, two.id, one.id]);

    const byCreated = await listTasks(owner.accessToken, ws.id, project.id, {
      sort: 'createdAt',
      direction: 'asc',
    });
    expect(byCreated.items.map((i) => i.id)).toEqual([one.id, two.id, three.id]);

    // Priority sorts by enum ordinal: LOW < MEDIUM < HIGH < URGENT.
    const byPriority = await listTasks(owner.accessToken, ws.id, project.id, {
      sort: 'priority',
      direction: 'asc',
    });
    expect(byPriority.items.map((i) => i.id)).toEqual([two.id, three.id, one.id]);

    // Key sorts lexicographically, so ALPHA-10 precedes ALPHA-2.
    await setTaskKey(one.id, 'ALPHA-10');
    await setTaskKey(two.id, 'ALPHA-2');
    await setTaskKey(three.id, 'ALPHA-1');
    const byKey = await listTasks(owner.accessToken, ws.id, project.id, {
      sort: 'key',
      direction: 'asc',
    });
    expect(byKey.items.map((i) => i.key)).toEqual(['ALPHA-1', 'ALPHA-10', 'ALPHA-2']);
  });

  it('T13: dueDate ascending places unset dates first', async () => {
    const { owner, ws, project } = await setup();
    const noDue = await makeTask(owner.accessToken, ws.id, project.id, { title: 'No due' });
    const due = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Has due',
      dueDate: '2000-01-01',
    });

    const data = await listTasks(owner.accessToken, ws.id, project.id, {
      sort: 'dueDate',
      direction: 'asc',
    });
    expect(data.items.map((i) => i.id)).toEqual([noDue.id, due.id]);
    expect(data.items[0]!.dueDate).toBeNull();
  });

  it('T14: due-state filtering uses each actor time zone calendar date', async () => {
    const owner = await register('f16-tz-owner@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    await prisma.user.update({
      where: { id: owner.user.id },
      data: { timeZone: 'Pacific/Kiritimati' },
    });

    const midway = await register('f16-tz-midway@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: midway.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await prisma.user.update({
      where: { id: midway.user.id },
      data: { timeZone: 'Pacific/Midway' },
    });

    const midwayToday = todayInTimeZone('Pacific/Midway');
    const task = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Due on Midway today',
      dueDate: midwayToday,
    });

    // Midway is still on that calendar date, so it is upcoming (>= today).
    const midwayUpcoming = await listTasks(midway.accessToken, ws.id, project.id, {
      due: 'UPCOMING',
    });
    expect(midwayUpcoming.items.map((i) => i.id)).toEqual([task.id]);

    // Kiritimati is at least one calendar day ahead, so the same task is overdue.
    const kiritimatiOverdue = await listTasks(owner.accessToken, ws.id, project.id, {
      due: 'OVERDUE',
    });
    expect(kiritimatiOverdue.items.map((i) => i.id)).toEqual([task.id]);
  });

  it('T15: list DTOs omit description and sensitive fields', async () => {
    const { owner, ws, project } = await setup();
    await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'DTO task',
      description: 'private details',
      startDate: '2026-06-01',
      dueDate: '2026-06-10',
      estimate: 3,
    });
    const data = await listTasks(owner.accessToken, ws.id, project.id);
    const item = data.items[0]!;

    expect(item).not.toHaveProperty('description');
    expect(item).not.toHaveProperty('passwordHash');
    expect(item).not.toHaveProperty('createdByUserId');
    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'workspaceId',
        'projectId',
        'key',
        'title',
        'statusId',
        'status',
        'createdBy',
        'assigneeId',
        'assignee',
        'priority',
        'startDate',
        'dueDate',
        'estimate',
        'labels',
        'milestone',
        'milestoneId',
        'parentTaskId',
        'recurrence',
        'recurrenceId',
        'recurrenceOccurrenceDate',
        'archivedAt',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
    expect(Object.keys(item.createdBy).sort()).toEqual(['displayName', 'id']);
    expect(item.startDate).toBe('2026-06-01');
    expect(item.dueDate).toBe('2026-06-10');
  });

  it('T16: foreign status and label IDs match nothing', async () => {
    const { owner, ws, project } = await setup();
    await makeTask(owner.accessToken, ws.id, project.id, { title: 'Own task' });

    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const foreignStatuses = await statuses(owner.accessToken, ws.id, otherProject.id);
    const foreignLabel = await createLabel(owner.accessToken, ws.id, otherProject.id, 'foreign');

    const byStatus = await listTasks(owner.accessToken, ws.id, project.id, {
      statusId: foreignStatuses[0]!.id,
    });
    expect(byStatus.items).toHaveLength(0);
    expect(byStatus.total).toBe(0);

    const byLabel = await listTasks(owner.accessToken, ws.id, project.id, {
      labelId: foreignLabel.id,
    });
    expect(byLabel.items).toHaveLength(0);
    expect(byLabel.total).toBe(0);
  });

  it('T18/R1: project overview reports real, project-scoped task counts', async () => {
    const { owner, ws, project, statuses: list } = await setup();
    const backlog = list.find((status) => status.key === 'BACKLOG')!;
    const done = list.find((status) => status.key === 'DONE')!;
    const today = todayInTimeZone('UTC');
    const plusDays = (date: string, days: number) =>
      new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

    await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Overdue',
      statusId: backlog.id,
      dueDate: '2000-01-01',
    });
    await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Due soon',
      statusId: done.id,
      dueDate: today,
    });
    await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Due at the 7-day boundary',
      statusId: backlog.id,
      dueDate: plusDays(today, 7),
    });
    await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Just beyond due-soon',
      statusId: backlog.id,
      dueDate: plusDays(today, 8),
    });
    const archived = await makeTask(owner.accessToken, ws.id, project.id, {
      title: 'Archived',
      statusId: done.id,
      dueDate: '2000-01-01',
    });
    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${archived.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    const response = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/overview`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.overview.taskSummary).toEqual({
      available: true,
      total: 4,
      byStatus: { BACKLOG: 3, DONE: 1 },
      overdue: 1,
      dueSoon: 2,
    });
  });
});
