import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();

async function cleanup(): Promise<void> {
  await prisma.savedView.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectLabel.deleteMany();
  await prisma.task.deleteMany();
  await prisma.projectWorkflowStatus.deleteMany();
  await prisma.projectMembership.deleteMany();
  await prisma.project.deleteMany();
  await prisma.workspaceMembership.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
}

async function register(email: string, displayName: string) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: 'password123456', displayName });
  expect(res.status).toBe(201);
  return { token: res.body.data.accessToken as string, userId: res.body.data.user.id as string };
}

async function createWorkspace(token: string, name: string, slug: string) {
  const res = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${token}`)
    .send({ name, slug });
  expect(res.status).toBe(201);
  return res.body.data.workspace.id as string;
}

async function createProject(token: string, workspaceId: string, name: string, key: string) {
  const res = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name, key });
  expect(res.status).toBe(201);
  return res.body.data.project.id as string;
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

describe('Saved views (Feature 33)', () => {
  it('supports personal CRUD/duplicate/reorder for TASK_LIST and enforces owner/workspace scope', async () => {
    const a = await register('a-sv@example.com', 'Alice');
    const b = await register('b-sv@example.com', 'Bob');
    const wsA = await createWorkspace(a.token, 'WS A', 'ws-a-sv');
    const wsB = await createWorkspace(b.token, 'WS B', 'ws-b-sv');
    const projectId = await createProject(a.token, wsA, 'Proj', 'SVP');

    const createRes = await request(app)
      .post(`/api/v1/workspaces/${wsA}/saved-views`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({
        name: 'My overdue',
        surface: 'TASK_LIST',
        config: {
          schemaVersion: 1,
          projectId,
          due: 'OVERDUE',
          archived: 'ACTIVE',
          sort: 'dueDate',
          direction: 'asc',
        },
      });
    expect(createRes.status).toBe(201);
    const viewId = createRes.body.data.savedView.id as string;
    expect(createRes.body.data.savedView.config.projectId).toBe(projectId);

    const listRes = await request(app)
      .get(`/api/v1/workspaces/${wsA}/saved-views?surface=TASK_LIST`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].name).toBe('My overdue');

    const getRes = await request(app)
      .get(`/api/v1/workspaces/${wsA}/saved-views/${viewId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(getRes.status).toBe(200);

    const patchRes = await request(app)
      .patch(`/api/v1/workspaces/${wsA}/saved-views/${viewId}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ name: 'Renamed' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.savedView.name).toBe('Renamed');

    const dupRes = await request(app)
      .post(`/api/v1/workspaces/${wsA}/saved-views/${viewId}/duplicate`)
      .set('Authorization', `Bearer ${a.token}`)
      .send();
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.data.savedView.name).toContain('copy');
    const dupId = dupRes.body.data.savedView.id as string;

    const reorderRes = await request(app)
      .post(`/api/v1/workspaces/${wsA}/saved-views/reorder`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ surface: 'TASK_LIST', orderedViewIds: [dupId, viewId] });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.items[0].id).toBe(dupId);

    const delRes = await request(app)
      .delete(`/api/v1/workspaces/${wsA}/saved-views/${viewId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(delRes.status).toBe(200);

    // other user cannot access
    const crossUser = await request(app)
      .get(`/api/v1/workspaces/${wsA}/saved-views/${dupId}`)
      .set('Authorization', `Bearer ${b.token}`);
    expect(crossUser.status).toBe(404);

    // wrong workspace membership denied
    const crossWs = await request(app)
      .get(`/api/v1/workspaces/${wsB}/saved-views/${dupId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(crossWs.status).toBe(404);
  });

  it('validates config strictly and enforces search config rules/conflicts', async () => {
    const a = await register('c-sv@example.com', 'Carol');
    const ws = await createWorkspace(a.token, 'WS C', 'ws-c-sv');

    const badKey = await request(app)
      .post(`/api/v1/workspaces/${ws}/saved-views`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({
        name: 'Bad',
        surface: 'WORKSPACE_SEARCH',
        config: { schemaVersion: 1, q: 'hi', nope: true },
      });
    expect(badKey.status).toBe(400);

    const missingProjectForLabel = await request(app)
      .post(`/api/v1/workspaces/${ws}/saved-views`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({
        name: 'Bad2',
        surface: 'WORKSPACE_SEARCH',
        config: { schemaVersion: 1, q: 'hi', labelId: 'lbl1' },
      });
    expect(missingProjectForLabel.status).toBe(400);

    const ok = await request(app)
      .post(`/api/v1/workspaces/${ws}/saved-views`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({
        name: 'Search',
        surface: 'WORKSPACE_SEARCH',
        config: { schemaVersion: 1, q: 'bug', taskState: 'ACTIVE' },
      });
    expect(ok.status).toBe(201);

    const conflict = await request(app)
      .post(`/api/v1/workspaces/${ws}/saved-views`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({
        name: ' search  ',
        surface: 'WORKSPACE_SEARCH',
        config: { schemaVersion: 1, q: 'other' },
      });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('SAVED_VIEW_NAME_CONFLICT');
  });
});
