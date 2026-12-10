import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskLabel.deleteMany();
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

async function register(email: string, displayName = 'User') {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; displayName: string },
  };
}

async function createWorkspace(accessToken: string, name: string) {
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name, slug });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string; slug: string };
}

async function addWorkspaceMember(workspaceId: string, userId: string, role: string) {
  return prisma.workspaceMembership.create({
    data: {
      workspaceId,
      userId,
      role: role as 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
      status: 'ACTIVE',
    },
  });
}

async function createProject(accessToken: string, workspaceId: string, visibility = 'WORKSPACE') {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key: 'ACT', name: 'Activity Project', visibility });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; key: string };
}

async function getStatuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{ id: string; category: string; name: string }>;
}

async function createTask(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  statusId: string,
  title = 'Feed task',
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title, statusId });
  expect(response.status).toBe(201);
  return response.body.data.task as { id: string; key: string; title: string };
}

describe('project activity feed (Feature 23)', () => {
  it('returns paginated project feed with task and membership events for authorized members', async () => {
    const owner = await register('feed-owner@example.com', 'Owner');
    const member = await register('feed-member@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken, 'Feed WS');
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id);
    const statuses = await getStatuses(owner.accessToken, ws.id, project.id);
    const todo = statuses.find((s) => s.category === 'TODO');
    expect(todo).toBeDefined();

    const task = await createTask(owner.accessToken, ws.id, project.id, todo!.id, 'Task for feed');

    const addMember = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: member.user.id, role: 'CONTRIBUTOR' });
    expect(addMember.status).toBe(201);

    const feed = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/activity?page=1&limit=20`)
      .set('Authorization', `Bearer ${member.accessToken}`);

    expect(feed.status).toBe(200);
    expect(feed.body.data.page).toBe(1);
    expect(feed.body.data.limit).toBe(20);
    expect(feed.body.data.total).toBeGreaterThanOrEqual(2);

    const items = feed.body.data.items as Array<{
      eventType: string;
      taskId: string | null;
      actor: { id: string };
      task: { key: string; title: string } | null;
      metadata: Record<string, unknown> | null;
    }>;

    const created = items.find((i) => i.eventType === 'TASK_CREATED');
    expect(created).toBeDefined();
    expect(created?.taskId).toBe(task.id);
    expect(created?.task?.key).toBe(task.key);
    expect(created?.actor.id).toBe(owner.user.id);

    const memberAdded = items.find((i) => i.eventType === 'PROJECT_MEMBER_ADDED');
    expect(memberAdded).toBeDefined();
    expect(memberAdded?.taskId).toBeNull();
    expect(memberAdded?.task).toBeNull();
    expect(memberAdded?.metadata).toMatchObject({
      targetUserId: member.user.id,
      targetDisplayName: 'Member',
      role: 'CONTRIBUTOR',
    });
  });

  it('supports eventType and actor filters with stable pagination', async () => {
    const owner = await register('filter-owner@example.com', 'Owner');
    const member = await register('filter-member@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken, 'Filter WS');
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id);
    const statuses = await getStatuses(owner.accessToken, ws.id, project.id);
    const todo = statuses.find((s) => s.category === 'TODO')!;
    await createTask(owner.accessToken, ws.id, project.id, todo.id, 'Task A');
    await createTask(owner.accessToken, ws.id, project.id, todo.id, 'Task B');

    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: member.user.id, role: 'VIEWER' });
    expect(add.status).toBe(201);

    const filtered = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/activity?eventType=PROJECT_MEMBER_ADDED&actorUserId=${encodeURIComponent(owner.user.id)}&page=1&limit=1`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);

    expect(filtered.status).toBe(200);
    expect(filtered.body.data.total).toBe(1);
    expect(filtered.body.data.items).toHaveLength(1);
    expect(filtered.body.data.items[0].eventType).toBe('PROJECT_MEMBER_ADDED');
    expect(filtered.body.data.items[0].actor.id).toBe(owner.user.id);
  });

  it('denies non-members and removed members', async () => {
    const owner = await register('deny-owner@example.com', 'Owner');
    const outsider = await register('deny-outsider@example.com', 'Outsider');
    const member = await register('deny-member@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken, 'Deny WS');
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id, 'PRIVATE');

    const outsiderRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/activity`)
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect(outsiderRes.status).toBe(404);

    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: member.user.id, role: 'VIEWER' });
    expect(add.status).toBe(201);

    const beforeRemove = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/activity`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(beforeRemove.status).toBe(200);

    const remove = await request(app)
      .delete(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/members/${add.body.data.member.id}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(remove.status).toBe(204);

    const afterRemove = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/activity`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(afterRemove.status).toBe(404);
  });

  it('rejects invalid query values', async () => {
    const owner = await register('invalid-owner@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'Invalid WS');
    const project = await createProject(owner.accessToken, ws.id);

    const badType = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/activity?eventType=NOT_REAL`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(badType.status).toBe(400);

    const badLimit = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/activity?limit=999`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(badLimit.status).toBe(400);
  });
});
