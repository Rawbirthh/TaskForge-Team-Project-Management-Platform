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
  await prisma.projectLabel.deleteMany();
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
  return response.body.data.workspace as { id: string };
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
  return response.body.data.project as { id: string; key: string };
}

async function getStatuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{
    id: string;
    category: 'TODO' | 'IN_PROGRESS' | 'DONE';
    isActive: boolean;
    name: string;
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
    milestoneId: string | null;
    status: { category: string };
  };
}

describe('Feature 35 project milestones', () => {
  it('supports milestone lifecycle, task association, progress, filters, and tenant isolation', async () => {
    const owner = await register('owner35@example.com', 'Owner 35', 'UTC');
    const other = await register('other35@example.com', 'Other 35', 'UTC');
    const ws1 = await createWorkspace(owner.accessToken, 'WS35 A');
    const ws2 = await createWorkspace(other.accessToken, 'WS35 B');
    const p1 = await createProject(owner.accessToken, ws1.id, 'MSA', 'Milestone A');
    const p2 = await createProject(other.accessToken, ws2.id, 'MSB', 'Milestone B');

    const statuses = await getStatuses(owner.accessToken, ws1.id, p1.id);
    const todo = statuses.find((s) => s.category === 'TODO')!;
    const done = statuses.find((s) => s.category === 'DONE')!;

    // create
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/milestones`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Beta Launch', description: 'Ship beta', targetDate: '2026-12-20' });
    expect(createRes.status, JSON.stringify(createRes.body)).toBe(201);
    const milestone = createRes.body.data.milestone as {
      id: string;
      status: string;
      progress: { totalTasks: number; completedTasks: number; completionPercent: number };
      overdue: boolean;
    };
    expect(milestone.status).toBe('OPEN');
    expect(milestone.progress).toEqual({ totalTasks: 0, completedTasks: 0, completionPercent: 0 });
    expect(milestone.overdue).toBe(false);

    // validation
    const badDate = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/milestones`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Bad', targetDate: '2026-02-30' });
    expect(badDate.status).toBe(400);

    // assign tasks
    const t1 = await createTask(owner.accessToken, ws1.id, p1.id, {
      title: 'Done task',
      statusId: done.id,
      milestoneId: milestone.id,
    });
    const t2 = await createTask(owner.accessToken, ws1.id, p1.id, {
      title: 'Todo task',
      statusId: todo.id,
      milestoneId: milestone.id,
    });
    expect(t1.milestoneId).toBe(milestone.id);

    // filter by milestone
    const filtered = await request(app)
      .get(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/tasks?milestoneId=${milestone.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.items).toHaveLength(2);

    // progress includes archived associated task (spec default)
    const archiveTaskRes = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/tasks/${t2.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveTaskRes.status).toBe(200);

    const listRes = await request(app)
      .get(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/milestones`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(listRes.status).toBe(200);
    const listed = listRes.body.data.items[0];
    expect(listed.progress).toEqual({ totalTasks: 2, completedTasks: 1, completionPercent: 50 });

    // complete/archive/reopen
    const completeRes = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/milestones/${milestone.id}/complete`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.milestone.status).toBe('COMPLETED');

    // cannot assign to completed milestone
    const blocked = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Blocked', milestoneId: milestone.id });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('MILESTONE_NOT_ASSIGNABLE');

    const reopenRes = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/milestones/${milestone.id}/reopen`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.milestone.status).toBe('OPEN');

    // tenant isolation: cannot read/mutate other workspace project milestone
    const crossRead = await request(app)
      .get(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/milestones`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect([403, 404]).toContain(crossRead.status);

    // cannot associate foreign milestone
    const foreignMilestone = await request(app)
      .post(`/api/v1/workspaces/${ws2.id}/projects/${p2.id}/milestones`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ name: 'Foreign' });
    expect(foreignMilestone.status).toBe(201);
    const foreignId = foreignMilestone.body.data.milestone.id as string;

    const crossAssign = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${p1.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Cross', milestoneId: foreignId });
    expect([400, 404]).toContain(crossAssign.status);
  });
});
