import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { listEligibleTaskWatcherRecipientIds } from '../src/services/task-watcher.service.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.notification.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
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

async function register(email: string, displayName = 'User') {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; displayName: string; email: string },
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

async function createProject(accessToken: string, workspaceId: string, key = 'ALPHA') {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key, name: `Project ${key}` });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string };
}

async function createTask(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Watch me' });
  expect(response.status).toBe(201);
  return response.body.data.task as { id: string; watcherCount: number; isWatching: boolean };
}

async function addProjectMember(
  ownerToken: string,
  workspaceId: string,
  projectId: string,
  userId: string,
  role: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER',
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/members`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ userId, role });
  expect(response.status).toBe(201);
}

describe('Task watchers (Feature 24)', () => {
  it('watch/unwatch is idempotent and task detail exposes watcher state', async () => {
    const owner = await register('owner@example.com', 'Owner');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id);
    const task = await createTask(owner.accessToken, workspace.id, project.id);

    expect(task.watcherCount).toBe(0);
    expect(task.isWatching).toBe(false);

    const watchRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    expect(watchRes.status).toBe(200);
    expect(watchRes.body.data).toMatchObject({
      taskId: task.id,
      isWatching: true,
      watcherCount: 1,
    });

    const watchAgain = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    expect(watchAgain.status).toBe(200);
    expect(watchAgain.body.data).toMatchObject({ isWatching: true, watcherCount: 1 });

    const detail = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.task).toMatchObject({ watcherCount: 1, isWatching: true });

    const unwatchRes = await request(app)
      .delete(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(unwatchRes.status).toBe(200);
    expect(unwatchRes.body.data).toMatchObject({ isWatching: false, watcherCount: 0 });

    const unwatchAgain = await request(app)
      .delete(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(unwatchAgain.status).toBe(200);
    expect(unwatchAgain.body.data).toMatchObject({ isWatching: false, watcherCount: 0 });

    const count = await prisma.taskWatcher.count({ where: { taskId: task.id } });
    expect(count).toBe(0);
  });

  it('lists watchers with safe fields and pagination bounds', async () => {
    const owner = await register('owner2@example.com', 'Owner Two');
    const member = await register('member2@example.com', 'Member Two');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id);
    const task = await createTask(owner.accessToken, workspace.id, project.id);

    // Make member an active workspace member + project member.
    await prisma.workspaceMembership.create({
      data: {
        workspaceId: workspace.id,
        userId: member.user.id,
        role: 'MEMBER',
        status: 'ACTIVE',
      },
    });
    await addProjectMember(owner.accessToken, workspace.id, project.id, member.user.id, 'VIEWER');

    await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({});

    const list = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watchers?page=1&limit=20`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.total).toBe(2);
    expect(list.body.data.items).toHaveLength(2);
    for (const item of list.body.data.items) {
      expect(item).toHaveProperty('userId');
      expect(item).toHaveProperty('displayName');
      expect(item).toHaveProperty('watchedAt');
      expect(item).not.toHaveProperty('email');
      expect(item).not.toHaveProperty('passwordHash');
    }

    const badLimit = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watchers?limit=999`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(badLimit.status).toBe(400);
  });

  it('denies cross-project watcher access and revoked member access', async () => {
    const owner = await register('owner3@example.com', 'Owner Three');
    const outsider = await register('outsider3@example.com', 'Outsider');
    const member = await register('member3@example.com', 'Member Three');
    const workspace = await createWorkspace(owner.accessToken);
    const projectA = await createProject(owner.accessToken, workspace.id, 'ALPHA');
    const projectB = await createProject(owner.accessToken, workspace.id, 'BETA');
    await prisma.project.update({ where: { id: projectA.id }, data: { visibility: 'PRIVATE' } });
    const taskA = await createTask(owner.accessToken, workspace.id, projectA.id);

    // outsider has no access
    const denied = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA.id}/watch`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({});
    expect([403, 404]).toContain(denied.status);

    // cross-project task id mismatch
    const cross = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${projectB.id}/tasks/${taskA.id}/watchers`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(cross.status).toBe(404);

    // member gets access then removed
    await prisma.workspaceMembership.create({
      data: {
        workspaceId: workspace.id,
        userId: member.user.id,
        role: 'MEMBER',
        status: 'ACTIVE',
      },
    });
    await addProjectMember(owner.accessToken, workspace.id, projectA.id, member.user.id, 'VIEWER');

    const watchOk = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA.id}/watch`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({});
    expect(watchOk.status).toBe(200);

    // remove project membership (revocation) - direct setup for access check
    await prisma.projectMembership.deleteMany({
      where: { projectId: projectA.id, userId: member.user.id },
    });

    const afterRemove = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA.id}/watchers`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect([403, 404]).toContain(afterRemove.status);
  });

  it('F28 contract helper returns only watchers with current project access', async () => {
    const owner = await register('owner4@example.com', 'Owner Four');
    const member = await register('member4@example.com', 'Member Four');
    const outsider = await register('outsider4@example.com', 'Outsider Four');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id, 'PRIV');
    await prisma.project.update({ where: { id: project.id }, data: { visibility: 'PRIVATE' } });
    const task = await createTask(owner.accessToken, workspace.id, project.id);

    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await addProjectMember(owner.accessToken, workspace.id, project.id, member.user.id, 'VIEWER');

    await prisma.workspaceMembership.create({
      data: {
        workspaceId: workspace.id,
        userId: outsider.user.id,
        role: 'MEMBER',
        status: 'ACTIVE',
      },
    });
    // outsider is workspace member but not a project member on PRIVATE project

    // both watch the task (owner and member can; outsider cannot via API)
    await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/watch`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({});

    // simulate stale watcher row for outsider (no current project access)
    await prisma.taskWatcher.create({
      data: {
        workspaceId: workspace.id,
        projectId: project.id,
        taskId: task.id,
        userId: outsider.user.id,
      },
    });

    const eligible = await listEligibleTaskWatcherRecipientIds(workspace.id, project.id, task.id);
    expect(eligible.sort()).toEqual([member.user.id, owner.user.id].sort());
    expect(eligible).not.toContain(outsider.user.id);
  });
});
