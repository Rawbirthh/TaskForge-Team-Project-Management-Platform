import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

interface LabelDto {
  id: string;
  projectId: string;
  name: string;
  color: string | null;
}

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectLabel.deleteMany();
  // Self-referential FK (parent_task_id) requires deleting child tasks first.
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
  await prisma.task.deleteMany();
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
    .send({ email, password: PASSWORD, displayName: 'Task User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string },
  };
}

async function createWorkspace(accessToken: string) {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'WS' });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string };
}

async function createProject(accessToken: string, workspaceId: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key: 'ALPHA', name: 'Alpha' });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string };
}

function labelsPath(wsId: string, projectId: string) {
  return `/api/v1/workspaces/${wsId}/projects/${projectId}/labels`;
}

async function setup() {
  const owner = await register(`f15label-${Math.random().toString(36).slice(2)}@example.com`);
  const ws = await createWorkspace(owner.accessToken);
  const project = await createProject(owner.accessToken, ws.id);
  return { owner, ws, project };
}

async function addMember(
  wsId: string,
  projectId: string,
  email: string,
  projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER',
) {
  const user = await register(email);
  await prisma.workspaceMembership.create({
    data: { workspaceId: wsId, userId: user.user.id, role: 'MEMBER', status: 'ACTIVE' },
  });
  await prisma.projectMembership.create({
    data: { projectId, userId: user.user.id, role: projectRole, status: 'ACTIVE' },
  });
  return user;
}

describe('project labels (Feature 15)', () => {
  it('T8: manager can create, list, rename, recolor and delete a label', async () => {
    const { owner, ws, project } = await setup();
    const path = labelsPath(ws.id, project.id);

    const created = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'bug', color: '#ef4444' });
    expect(created.status).toBe(201);
    const label = created.body.data.label as LabelDto;
    expect(label.name).toBe('bug');
    expect(label.color).toBe('#ef4444');
    expect(label.projectId).toBe(project.id);

    const list = await request(app).get(path).set('Authorization', `Bearer ${owner.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(list.body.data.items).toHaveLength(1);

    const patched = await request(app)
      .patch(`${path}/${label.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'defect', color: null });
    expect(patched.status).toBe(200);
    expect(patched.body.data.label).toMatchObject({ name: 'defect', color: null });

    const removed = await request(app)
      .delete(`${path}/${label.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(removed.status).toBe(204);
    expect(removed.text).toBe('');
    expect(await prisma.projectLabel.count({ where: { id: label.id } })).toBe(0);
  });

  it('T8b: duplicate label names are rejected', async () => {
    const { owner, ws, project } = await setup();
    const path = labelsPath(ws.id, project.id);
    const first = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'duplicate' });
    expect(first.status).toBe(201);
    const second = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'duplicate' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('LABEL_NAME_TAKEN');
  });

  it('T11: contributors, viewers and guests cannot manage labels', async () => {
    const { owner, ws, project } = await setup();
    const contributor = await addMember(
      ws.id,
      project.id,
      'f15label-contributor@example.com',
      'CONTRIBUTOR',
    );
    const viewer = await addMember(ws.id, project.id, 'f15label-viewer@example.com', 'VIEWER');
    const guest = await register('f15label-guest@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: guest.user.id, role: 'GUEST', status: 'ACTIVE' },
    });
    await prisma.projectMembership.create({
      data: {
        projectId: project.id,
        userId: guest.user.id,
        role: 'CONTRIBUTOR',
        status: 'ACTIVE',
      },
    });
    const path = labelsPath(ws.id, project.id);

    for (const actor of [contributor, viewer, guest]) {
      expect(
        (
          await request(app)
            .post(path)
            .set('Authorization', `Bearer ${actor.accessToken}`)
            .send({ name: 'denied' })
        ).status,
      ).toBe(403);
    }
    const label = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'allowed' });
    expect(label.status).toBe(201);
    const labelId = (label.body.data.label as LabelDto).id;

    expect(
      (
        await request(app)
          .patch(`${path}/${labelId}`)
          .set('Authorization', `Bearer ${contributor.accessToken}`)
          .send({ name: 'denied' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`${path}/${labelId}`)
          .set('Authorization', `Bearer ${viewer.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (await request(app).get(path).set('Authorization', `Bearer ${viewer.accessToken}`)).status,
    ).toBe(200);
  });

  it('T16: a project cannot exceed 50 labels', async () => {
    const { owner, ws, project } = await setup();
    const path = labelsPath(ws.id, project.id);
    for (let index = 0; index < 50; index += 1) {
      const response = await request(app)
        .post(path)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: `label-${index}` });
      expect(response.status).toBe(201);
    }
    const overflow = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'label-50' });
    expect(overflow.status).toBe(409);
    expect(overflow.body.error.code).toBe('LABEL_LIMIT_REACHED');
  });

  it('T27: deleting a label detaches it from every task atomically', async () => {
    const { owner, ws, project } = await setup();
    const path = labelsPath(ws.id, project.id);
    const label = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'shared' });
    const labelId = (label.body.data.label as LabelDto).id;

    const taskIds: string[] = [];
    for (const title of ['one', 'two']) {
      const task = await request(app)
        .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ title, labelIds: [labelId] });
      expect(task.status).toBe(201);
      taskIds.push((task.body.data.task as { id: string }).id);
    }
    expect(await prisma.taskLabel.count({ where: { labelId } })).toBe(2);

    const removed = await request(app)
      .delete(`${path}/${labelId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(removed.status).toBe(204);
    expect(await prisma.taskLabel.count()).toBe(0);
    for (const taskId of taskIds) {
      const read = await request(app)
        .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`);
      expect(read.body.data.task.labels).toEqual([]);
    }
  });

  it('T29: list is paginated, filtered and bounded', async () => {
    const { owner, ws, project } = await setup();
    const path = labelsPath(ws.id, project.id);
    const names = ['alpha', 'beta', 'gamma'];
    for (const name of names) {
      const response = await request(app)
        .post(path)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name });
      expect(response.status).toBe(201);
    }

    const filtered = await request(app)
      .get(`${path}?q=al`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.total).toBe(1);
    expect(filtered.body.data.items[0].name).toBe('alpha');

    const paged = await request(app)
      .get(`${path}?page=2&limit=2`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(paged.status).toBe(200);
    expect(paged.body.data).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect(paged.body.data.items).toHaveLength(1);
    expect(paged.body.data.items[0].name).toBe('gamma');

    const tooLarge = await request(app)
      .get(`${path}?limit=51`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('T30: label endpoints require authentication', async () => {
    const { ws, project } = await setup();
    const path = labelsPath(ws.id, project.id);
    for (const response of [
      await request(app).get(path),
      await request(app).post(path).send({ name: 'x' }),
      await request(app).patch(`${path}/anything`).send({ name: 'x' }),
      await request(app).delete(`${path}/anything`),
    ]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
  });
});
