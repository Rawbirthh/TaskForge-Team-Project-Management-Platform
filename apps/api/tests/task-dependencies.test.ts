import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.notification.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskDependency.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskDueDateReminder.deleteMany();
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

async function createTask(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  title: string,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title });
  expect(response.status).toBe(201);
  return response.body.data.task as {
    id: string;
    key: string;
    title: string;
    dependencySummary?: { blockedByIncompleteCount: number; blockingCount: number };
  };
}

// (helper removed; test uses owner-only flows)

describe('Task dependencies (Feature 36)', () => {
  it('creates, lists, and removes a dependency with canonical direction', async () => {
    const owner = await register('owner@example.com', 'Owner');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id);
    const t1 = await createTask(owner.accessToken, workspace.id, project.id, 'Task 1');
    const t2 = await createTask(owner.accessToken, workspace.id, project.id, 'Task 2');

    const createRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t2.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: t1.id, relation: 'BLOCKED_BY' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.dependency.relation).toBe('BLOCKED_BY');
    expect(createRes.body.data.dependency.relatedTask.id).toBe(t1.id);
    expect(createRes.body.data.dependency.isSatisfied).toBe(false);

    const listRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t2.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.blockedByIncompleteCount).toBe(1);
    expect(listRes.body.data.blockers.total).toBe(1);
    expect(listRes.body.data.blocking.total).toBe(0);

    const listBlocker = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t1.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(listBlocker.status).toBe(200);
    expect(listBlocker.body.data.blockers.total).toBe(0);
    expect(listBlocker.body.data.blocking.total).toBe(1);
    expect(listBlocker.body.data.blocking.items[0].relation).toBe('BLOCKING');

    const depId = createRes.body.data.dependency.id as string;
    const delRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t2.id}/dependencies/${depId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data).toMatchObject({ deleted: true, dependencyId: depId });

    const after = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t2.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(after.body.data.blockers.total).toBe(0);
    expect(after.body.data.blockedByIncompleteCount).toBe(0);
  });

  it('rejects self, duplicate, and cycle dependencies', async () => {
    const owner = await register('owner2@example.com', 'Owner');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id, 'BETA');
    const a = await createTask(owner.accessToken, workspace.id, project.id, 'A');
    const b = await createTask(owner.accessToken, workspace.id, project.id, 'B');
    const c = await createTask(owner.accessToken, workspace.id, project.id, 'C');

    const self = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${a.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: a.id, relation: 'BLOCKED_BY' });
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe('TASK_DEPENDENCY_SELF');

    const ab = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${b.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: a.id, relation: 'BLOCKED_BY' });
    expect(ab.status).toBe(201);

    const dup = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${a.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: b.id, relation: 'BLOCKING' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('TASK_DEPENDENCY_DUPLICATE');

    const bc = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${c.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: b.id, relation: 'BLOCKED_BY' });
    expect(bc.status).toBe(201);

    // c blocked by b, b blocked by a => adding a blocked by c would create cycle
    const cycle = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${a.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: c.id, relation: 'BLOCKED_BY' });
    expect(cycle.status).toBe(409);
    expect(cycle.body.error.code).toBe('TASK_DEPENDENCY_CYCLE');
  });

  it('enforces authz and rejects cross-project links', async () => {
    const owner = await register('owner3@example.com', 'Owner');
    const outsider = await register('outsider3@example.com', 'Outsider');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id, 'GAMMA');
    const project2 = await createProject(owner.accessToken, workspace.id, 'DELTA');
    const t1 = await createTask(owner.accessToken, workspace.id, project.id, 'P1 Task');
    const t2 = await createTask(owner.accessToken, workspace.id, project2.id, 'P2 Task');

    const forbidden = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t1.id}/dependencies`)
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect(forbidden.status).toBe(404); // opaque project access

    const cross = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${t1.id}/dependencies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: t2.id, relation: 'BLOCKED_BY' });
    expect(cross.status).toBe(404);
    expect(cross.body.error.code).toBe('RELATED_TASK_NOT_FOUND');
  });

  it('marks DONE blocker as satisfied and exposes dependency summary on task detail', async () => {
    const owner = await register('owner4@example.com', 'Owner');
    const workspace = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspace.id, 'EPSI');
    const blocker = await createTask(owner.accessToken, workspace.id, project.id, 'Blocker');
    const blocked = await createTask(owner.accessToken, workspace.id, project.id, 'Blocked');

    await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${blocked.id}/dependencies`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ relatedTaskId: blocker.id, relation: 'BLOCKED_BY' })
      .expect(201);

    const before = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${blocked.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(before.status).toBe(200);
    expect(before.body.data.task.dependencySummary).toEqual({
      blockedByIncompleteCount: 1,
      blockingCount: 0,
    });

    // Move blocker to DONE status
    const statusesRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(statusesRes.status).toBe(200);
    const statuses = (statusesRes.body.data.statuses ??
      statusesRes.body.data.items ??
      []) as Array<{
      id: string;
      category: string;
    }>;
    const done = statuses.find((s) => s.category === 'DONE');
    expect(done).toBeTruthy();

    const moveRes = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${blocker.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: done!.id });
    expect(moveRes.status).toBe(200);

    const after = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${blocked.id}/dependencies`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(after.status).toBe(200);
    expect(after.body.data.blockedByIncompleteCount).toBe(0);
    expect(after.body.data.blockers.items[0].isSatisfied).toBe(true);
  });
});
