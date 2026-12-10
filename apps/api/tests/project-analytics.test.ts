import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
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
  await prisma.user.update({ where: { id: user.id }, data: { timeZone } });
  return { accessToken, user };
}

async function createWorkspace(accessToken: string, name: string) {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string; name: string };
}

async function createProject(
  accessToken: string,
  workspaceId: string,
  key: string,
  name: string,
  visibility: 'WORKSPACE' | 'PRIVATE' = 'WORKSPACE',
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key, name, visibility });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data.project as { id: string; key: string; name: string };
}

async function statuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{
    id: string;
    key: string;
    name: string;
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
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data.task as {
    id: string;
    key: string;
    statusId: string;
    dueDate: string | null;
    assigneeId: string | null;
    updatedAt: string;
  };
}

async function addMembership(
  workspaceId: string,
  userId: string,
  role: 'ADMIN' | 'MEMBER' | 'GUEST',
) {
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId, role, status: 'ACTIVE' },
  });
}

describe('Feature 34: analytics', () => {
  it('returns project analytics with scoped metrics and validates range/auth', async () => {
    const owner = await register('f34-owner@example.com', 'Owner', 'UTC');
    const member = await register('f34-member@example.com', 'Member', 'UTC');
    const outsider = await register('f34-outsider@example.com', 'Outsider', 'UTC');
    const ws = await createWorkspace(owner.accessToken, 'Analytics WS');
    await addMembership(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id, 'ANL', 'Analytics Project');
    const st = await statuses(owner.accessToken, ws.id, project.id);
    const todo = st.find((s) => s.category === 'TODO')!;
    const inProgress = st.find((s) => s.category === 'IN_PROGRESS')!;
    const done = st.find((s) => s.category === 'DONE')!;

    const t1 = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Overdue open',
      statusId: todo.id,
      dueDate: '2026-06-01',
      assigneeId: owner.user.id,
      estimate: 3,
    });
    const t2 = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Done task',
      statusId: inProgress.id,
      dueDate: '2026-06-10',
      assigneeId: owner.user.id,
      estimate: 2,
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Unassigned active',
      statusId: todo.id,
      dueDate: '2099-06-20',
      estimate: 5,
    });

    const move = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${t2.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: done.id, expectedUpdatedAt: t2.updatedAt });
    expect(move.status).toBe(200);

    await prisma.task.update({
      where: { id: t1.id },
      data: { createdAt: new Date('2026-06-05T10:00:00.000Z') },
    });
    await prisma.task.update({
      where: { id: t2.id },
      data: { createdAt: new Date('2026-06-06T10:00:00.000Z') },
    });
    await prisma.taskActivity.updateMany({
      where: { taskId: t2.id, eventType: 'TASK_STATUS_CHANGED' },
      data: { createdAt: new Date('2026-06-07T10:00:00.000Z') },
    });

    const res = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/analytics?from=2026-06-01&to=2026-06-10`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.projectId).toBe(project.id);
    expect(data.range.from).toBe('2026-06-01');
    expect(data.range.to).toBe('2026-06-10');
    expect(data.statusDistribution.totalTasks).toBe(3);
    const doneBucket = data.statusDistribution.statuses.find(
      (s: { category: string; count: number }) => s.category === 'DONE',
    );
    expect(doneBucket.count).toBe(1);
    expect(data.overdue.count).toBe(1);
    const createdTotal = data.createdVsCompleted.series.reduce(
      (s: number, d: { createdCount: number }) => s + d.createdCount,
      0,
    );
    const completedTotal = data.createdVsCompleted.series.reduce(
      (s: number, d: { completedCount: number }) => s + d.completedCount,
      0,
    );
    expect(createdTotal).toBe(2);
    expect(completedTotal).toBe(1);
    expect(data.workload.unassigned.activeTaskCount).toBe(1);
    expect(
      data.workload.assignees.some(
        (a: { assignee: { id: string }; activeTaskCount: number }) =>
          a.assignee.id === owner.user.id && a.activeTaskCount === 1,
      ),
    ).toBe(true);

    const badRange = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/analytics?from=2026-06-10&to=2026-06-01`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(badRange.status).toBe(400);

    const denied = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/analytics`)
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect(denied.status).toBe(404);
  });

  it('workspace summary scopes to accessible projects and denies guest', async () => {
    const owner = await register('f34-ws-owner@example.com', 'Owner', 'UTC');
    const guest = await register('f34-ws-guest@example.com', 'Guest', 'UTC');
    const member = await register('f34-ws-member@example.com', 'Member', 'UTC');
    const ws = await createWorkspace(owner.accessToken, 'Scope WS');
    await addMembership(ws.id, guest.user.id, 'GUEST');
    await addMembership(ws.id, member.user.id, 'MEMBER');

    const pub = await createProject(owner.accessToken, ws.id, 'PUB', 'Public', 'WORKSPACE');
    const priv = await createProject(owner.accessToken, ws.id, 'PRV', 'Private', 'PRIVATE');
    const pubStatuses = await statuses(owner.accessToken, ws.id, pub.id);
    const privStatuses = await statuses(owner.accessToken, ws.id, priv.id);
    await createTask(owner.accessToken, ws.id, pub.id, {
      title: 'Pub task',
      statusId: pubStatuses[0]!.id,
      dueDate: '2020-01-01',
    });
    await createTask(owner.accessToken, ws.id, priv.id, {
      title: 'Priv task',
      statusId: privStatuses[0]!.id,
      dueDate: '2020-01-01',
    });

    const memberRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/analytics/summary?from=2026-06-01&to=2026-06-10`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(memberRes.status).toBe(200);
    expect(memberRes.body.data.total).toBe(1);
    expect(memberRes.body.data.items[0].project.key).toBe('PUB');
    expect(memberRes.body.data.totals.overdueTaskCount).toBe(1);

    const guestRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/analytics/summary`)
      .set('Authorization', `Bearer ${guest.accessToken}`);
    expect(guestRes.status).toBe(403);
    expect(guestRes.body.error.code).toBe('WORKSPACE_ANALYTICS_FORBIDDEN');
  });
});
