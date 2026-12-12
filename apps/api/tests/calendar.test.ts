import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskDueDateReminder.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.outboxEvent.deleteMany();
  await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
  await prisma.task.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectLabel.deleteMany();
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
  await prisma.userNotificationPreference.deleteMany();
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

async function register(email: string, displayName: string, timeZone = 'UTC') {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(response.status).toBe(201);
  const accessToken = response.body.data.accessToken as string;
  const user = response.body.data.user as { id: string; displayName: string };
  if (timeZone !== 'UTC') {
    await prisma.user.update({ where: { id: user.id }, data: { timeZone } });
  }
  return { accessToken, user };
}

async function createWorkspace(accessToken: string, name: string, slug?: string) {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send(slug ? { name, slug } : { name });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string; slug: string };
}

async function addMember(
  workspaceId: string,
  userId: string,
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
) {
  return prisma.workspaceMembership.create({
    data: { workspaceId, userId, role, status: 'ACTIVE' },
    select: { id: true },
  });
}

async function createProject(
  accessToken: string,
  workspaceId: string,
  body: Record<string, unknown>,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; key: string; name: string };
}

async function listStatuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{
    id: string;
    key: string;
    category: 'TODO' | 'IN_PROGRESS' | 'DONE';
  }>;
}

async function createTask(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  body: Record<string, unknown>,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
  expect(response.status).toBe(201);
  return response.body.data.task as {
    id: string;
    key: string;
    title: string;
    projectId: string;
    startDate: string | null;
    dueDate: string | null;
  };
}

async function createMilestone(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  body: Record<string, unknown>,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/milestones`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
  expect(response.status).toBe(201);
  return response.body.data.milestone as { id: string; name: string; targetDate: string | null };
}

describe('Feature 44 calendar (read-only)', () => {
  it('validates auth and range/query params', async () => {
    const owner = await register('cal-owner@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'Cal WS');
    const project = await createProject(owner.accessToken, ws.id, { key: 'CAL', name: 'Calendar' });

    const unauth = await request(app).get(
      `/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`,
    );
    expect(unauth.status).toBe(401);

    const missing = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');

    const reversed = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`)
      .query({ from: '2026-12-10', to: '2026-12-01' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(reversed.status).toBe(400);

    const tooLarge = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`)
      .query({ from: '2026-01-01', to: '2026-04-30' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(tooLarge.status).toBe(400);

    const badDate = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`)
      .query({ from: '2026-02-30', to: '2026-03-01' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(badDate.status).toBe(400);
  });

  it('returns project calendar items with effective-date rules and excludes undated tasks', async () => {
    const owner = await register('cal-place@example.com', 'Owner', 'Asia/Jerusalem');
    const ws = await createWorkspace(owner.accessToken, 'Place WS');
    const project = await createProject(owner.accessToken, ws.id, {
      key: 'PLC',
      name: 'Placement',
    });
    const statuses = await listStatuses(owner.accessToken, ws.id, project.id);
    const todo = statuses.find((s) => s.category === 'TODO')!;
    const done = statuses.find((s) => s.category === 'DONE')!;

    const dueTask = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Due wins',
      statusId: todo.id,
      startDate: '2026-12-03',
      dueDate: '2026-12-05',
    });
    const startOnly = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Start only',
      statusId: todo.id,
      startDate: '2026-12-04',
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Undated',
      statusId: todo.id,
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Out of range',
      statusId: todo.id,
      dueDate: '2026-12-20',
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Done task',
      statusId: done.id,
      dueDate: '2026-12-06',
    });

    const milestone = await createMilestone(owner.accessToken, ws.id, project.id, {
      name: 'Beta',
      targetDate: '2026-12-05',
    });

    const res = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`)
      .query({ from: '2026-12-01', to: '2026-12-07' })
      .set('Authorization', `Bearer ${owner.accessToken}`);

    expect(res.status).toBe(200);
    const calendar = res.body.data.calendar;
    expect(calendar.scope).toBe('project');
    expect(calendar.projectId).toBe(project.id);
    expect(calendar.timeZone).toBe('Asia/Jerusalem');
    expect(calendar.truncated).toBe(false);
    expect(calendar.counts.taskItems).toBe(3);
    expect(calendar.counts.milestoneItems).toBe(1);

    const items = calendar.items as Array<Record<string, unknown>>;
    const byTitle = new Map(items.map((i) => [i.title, i]));
    expect(byTitle.has('Undated')).toBe(false);
    expect(byTitle.has('Out of range')).toBe(false);

    const due = byTitle.get('Due wins')!;
    expect(due.effectiveDate).toBe('2026-12-05');
    expect(due.startDate).toBe('2026-12-03');
    expect(due.dueDate).toBe('2026-12-05');
    expect(due.isStartDateOnly).toBe(false);

    const start = byTitle.get('Start only')!;
    expect(start.effectiveDate).toBe('2026-12-04');
    expect(start.dueDate).toBeNull();
    expect(start.isStartDateOnly).toBe(true);

    expect(calendar.milestones[0]).toMatchObject({
      id: milestone.id,
      name: 'Beta',
      targetDate: '2026-12-05',
    });

    // statusCategory filter
    const todoOnly = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/calendar`)
      .query({ from: '2026-12-01', to: '2026-12-07', statusCategory: 'TODO' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(todoOnly.status).toBe(200);
    const todoTitles = (todoOnly.body.data.calendar.items as Array<{ title: string }>).map(
      (i) => i.title,
    );
    expect(todoTitles).toContain('Due wins');
    expect(todoTitles).toContain('Start only');
    expect(todoTitles).not.toContain('Done task');
    expect(dueTask.id).toBeTruthy();
    expect(startOnly.id).toBeTruthy();
  });

  it('enforces project access (no private-project leak) and workspace scoping', async () => {
    const owner = await register('cal-owner2@example.com', 'Owner');
    const member = await register('cal-member2@example.com', 'Member');
    const outsider = await register('cal-outsider2@example.com', 'Outsider');
    const ws = await createWorkspace(owner.accessToken, 'Scope WS');
    await addMember(ws.id, member.user.id, 'MEMBER');

    const shared = await createProject(owner.accessToken, ws.id, { key: 'SHRD', name: 'Shared' });
    const priv = await createProject(owner.accessToken, ws.id, {
      key: 'PRIV',
      name: 'Private',
      visibility: 'PRIVATE',
    });
    await prisma.projectMembership.create({
      data: { projectId: shared.id, userId: member.user.id, role: 'CONTRIBUTOR', status: 'ACTIVE' },
    });

    const sharedStatuses = await listStatuses(owner.accessToken, ws.id, shared.id);
    const privStatuses = await listStatuses(owner.accessToken, ws.id, priv.id);

    await createTask(owner.accessToken, ws.id, shared.id, {
      title: 'Shared task',
      statusId: sharedStatuses[0]!.id,
      dueDate: '2026-12-05',
    });
    await createTask(owner.accessToken, ws.id, priv.id, {
      title: 'Private task',
      statusId: privStatuses[0]!.id,
      dueDate: '2026-12-05',
    });
    await createMilestone(owner.accessToken, ws.id, priv.id, {
      name: 'Private milestone',
      targetDate: '2026-12-05',
    });

    // project calendar: member cannot read private project
    const denied = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${priv.id}/calendar`)
      .query({ from: '2026-12-01', to: '2026-12-31' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(denied.status).toBe(404);

    // workspace calendar: only accessible project items returned
    const wsCal = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/calendar`)
      .query({ from: '2026-12-01', to: '2026-12-31' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(wsCal.status).toBe(200);
    const titles = (
      wsCal.body.data.calendar.items as Array<{ title: string; project: { key: string } }>
    ).map((i) => i.title);
    expect(titles).toContain('Shared task');
    expect(titles).not.toContain('Private task');
    expect(wsCal.body.data.calendar.milestones).toEqual([]);
    expect(wsCal.body.data.calendar.items[0].project.key).toBe('SHRD');

    // inaccessible projectId filter returns empty (no leak)
    const filtered = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/calendar`)
      .query({ from: '2026-12-01', to: '2026-12-31', projectId: priv.id })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.calendar.items).toEqual([]);
    expect(filtered.body.data.calendar.milestones).toEqual([]);

    // outsider cannot read workspace calendar
    const outsiderRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/calendar`)
      .query({ from: '2026-12-01', to: '2026-12-31' })
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect([403, 404]).toContain(outsiderRes.status);
  });
});
