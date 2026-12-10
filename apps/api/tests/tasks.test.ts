import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

type TaskDto = {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  status: {
    id: string;
    key: string;
    name: string;
    category: 'TODO' | 'IN_PROGRESS' | 'DONE';
    color: string | null;
  };
  createdBy: { id: string; displayName: string };
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
    .send({ email, password: PASSWORD, displayName: 'Task User' });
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
  return response.body.data.project as { id: string };
}

async function statuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as StatusDto[];
}

function createTaskRequest(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  body: Record<string, unknown> = {},
) {
  return request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'A task', ...body });
}

function getTaskRequest(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  taskId: string,
) {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`)
    .set('Authorization', `Bearer ${accessToken}`);
}

function patchTaskRequest(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  taskId: string,
  body: Record<string, unknown>,
) {
  return request(app)
    .patch(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
}

async function setup() {
  const owner = await register(`f14-${Math.random().toString(36).slice(2)}@example.com`);
  const ws = await createWorkspace(owner.accessToken);
  const project = await createProject(owner.accessToken, ws.id);
  return { owner, ws, project };
}

async function makeTask(
  owner: { accessToken: string },
  ws: { id: string },
  project: { id: string },
  body: Record<string, unknown> = {},
) {
  const response = await createTaskRequest(owner.accessToken, ws.id, project.id, body);
  expect(response.status).toBe(201);
  return response.body.data.task as TaskDto;
}

describe('tasks (Feature 14)', () => {
  it('T1: create then read task detail', async () => {
    const { owner, ws, project } = await setup();
    const created = await makeTask(owner, ws, project, {
      title: 'Fix login redirect',
      description: 'Users land on / after login.',
    });
    expect(created.key).toBe('ALPHA-1');
    expect(created.title).toBe('Fix login redirect');
    expect(created.description).toBe('Users land on / after login.');
    expect(created.createdBy.displayName).toBe('Task User');
    expect(created.archivedAt).toBeNull();
    expect(created.status.category).toBe('TODO');
    expect(typeof created.createdAt).toBe('string');

    const read = await getTaskRequest(owner.accessToken, ws.id, project.id, created.id);
    expect(read.status).toBe(200);
    expect(read.body.data.task).toEqual(created);
  });

  it('T2: sequential keys use the per-project counter', async () => {
    const { owner, ws, project } = await setup();
    const tasks = [];
    for (let i = 0; i < 3; i += 1) {
      tasks.push(await makeTask(owner, ws, project, { title: `Task ${i}` }));
    }
    expect(tasks.map((t) => t.key)).toEqual(['ALPHA-1', 'ALPHA-2', 'ALPHA-3']);
    const row = await prisma.project.findUnique({
      where: { id: project.id },
      select: { taskCounter: true },
    });
    expect(row?.taskCounter).toBe(3);
  });

  it('T3: concurrent creates produce unique keys', async () => {
    const { owner, ws, project } = await setup();
    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        createTaskRequest(owner.accessToken, ws.id, project.id, { title: `Concurrent ${index}` }),
      ),
    );
    for (const response of responses) {
      expect(response.status).toBe(201);
    }
    const keys = responses.map((r) => (r.body.data.task as TaskDto).key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(await prisma.task.count({ where: { projectId: project.id } })).toBe(6);
  });

  it('T4: omitted statusId selects the first active TODO status', async () => {
    const { owner, ws, project } = await setup();
    const list = await statuses(owner.accessToken, ws.id, project.id);
    const task = await makeTask(owner, ws, project);
    expect(task.statusId).toBe(list[0]!.id);
    expect(list[0]!.key).toBe('BACKLOG');
  });

  it('T5: a valid same-project active statusId is honored', async () => {
    const { owner, ws, project } = await setup();
    const list = await statuses(owner.accessToken, ws.id, project.id);
    const inProgress = list.find((s) => s.key === 'IN_PROGRESS')!;
    const task = await makeTask(owner, ws, project, { statusId: inProgress.id });
    expect(task.statusId).toBe(inProgress.id);
    expect(task.status).toMatchObject({
      id: inProgress.id,
      key: 'IN_PROGRESS',
      name: 'In Progress',
      category: 'IN_PROGRESS',
    });
  });

  it('T6: authorized manager updates title, description and status', async () => {
    const { owner, ws, project } = await setup();
    const list = await statuses(owner.accessToken, ws.id, project.id);
    const done = list.find((s) => s.key === 'DONE')!;
    const task = await makeTask(owner, ws, project);

    const response = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      title: 'Updated title',
      description: 'Updated description',
      statusId: done.id,
    });
    expect(response.status).toBe(200);
    const updated = response.body.data.task as TaskDto;
    expect(updated.title).toBe('Updated title');
    expect(updated.description).toBe('Updated description');
    expect(updated.statusId).toBe(done.id);
    expect(updated.key).toBe(task.key);
    expect(updated.createdBy).toEqual(task.createdBy);
    expect(updated.updatedAt >= task.updatedAt).toBe(true);
  });

  it('T7: empty update and oversized fields are rejected', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);

    const empty = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const longTitle = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      title: 'x'.repeat(201),
    });
    expect(longTitle.status).toBe(400);

    const longDescription = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      title: 'Valid title',
      description: 'y'.repeat(5001),
    });
    expect(longDescription.status).toBe(400);
  });

  it('T8: description can be cleared with null', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project, { description: 'Before' });
    const response = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      description: null,
    });
    expect(response.status).toBe(200);
    expect((response.body.data.task as TaskDto).description).toBeNull();
  });

  it('T9: unknown, foreign and inactive status IDs are rejected', async () => {
    const { owner, ws, project } = await setup();
    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const foreignStatuses = await statuses(owner.accessToken, ws.id, otherProject.id);
    const ownStatuses = await statuses(owner.accessToken, ws.id, project.id);

    const unknown = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      statusId: 'does-not-exist',
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('WORKFLOW_STATUS_NOT_FOUND');

    const foreign = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      statusId: foreignStatuses[0]!.id,
    });
    expect(foreign.status).toBe(404);

    const backlog = ownStatuses.find((s) => s.key === 'BACKLOG')!;
    const deactivate = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${backlog.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);

    const inactive = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      statusId: backlog.id,
    });
    expect(inactive.status).toBe(400);
    expect(inactive.body.error.code).toBe('INVALID_STATUS');
  });

  it('T10: missing or blank title is rejected', async () => {
    const { owner, ws, project } = await setup();
    const missing = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ description: 'No title' });
    expect(missing.status).toBe(400);

    const blank = await createTaskRequest(owner.accessToken, ws.id, project.id, { title: '   ' });
    expect(blank.status).toBe(400);
  });

  it('T11: trusted fields submitted in the body are ignored', async () => {
    const { owner, ws, project } = await setup();
    const response = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      title: 'Clean task',
      workspaceId: 'forged-workspace',
      projectId: 'forged-project',
      createdByUserId: 'forged-user',
      key: 'FORGED-999',
      archivedAt: '2020-01-01T00:00:00.000Z',
      statusId: undefined,
    });
    expect(response.status).toBe(201);
    const task = response.body.data.task as TaskDto;
    expect(task.workspaceId).toBe(ws.id);
    expect(task.projectId).toBe(project.id);
    expect(task.createdBy.id).toBe(owner.user.id);
    expect(task.key).toBe('ALPHA-1');
    expect(task.archivedAt).toBeNull();
  });

  it('T12: PATCH on an archived task is rejected', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    const archive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archive.status).toBe(200);

    const patch = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      title: 'Should not apply',
    });
    expect(patch.status).toBe(409);
    expect(patch.body.error.code).toBe('TASK_ARCHIVED');
    const read = await getTaskRequest(owner.accessToken, ws.id, project.id, task.id);
    expect((read.body.data.task as TaskDto).title).toBe('A task');
  });

  it('T13: non-member of a private project cannot create', async () => {
    const { owner, ws } = await setup();
    const project = await createProject(owner.accessToken, ws.id, {
      key: 'PRIV',
      name: 'Private',
      visibility: 'PRIVATE',
    });
    const other = await register('f14-t13-other@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: other.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });

    const response = await createTaskRequest(other.accessToken, ws.id, project.id);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('PROJECT_NOT_FOUND');
    expect(await prisma.task.count()).toBe(0);
  });

  it('T14: viewer and implicit workspace member cannot write tasks', async () => {
    const { owner, ws, project } = await setup();
    const viewer = await register('f14-t14-viewer@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: viewer.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await prisma.projectMembership.create({
      data: { projectId: project.id, userId: viewer.user.id, role: 'VIEWER', status: 'ACTIVE' },
    });
    const task = await makeTask(owner, ws, project);

    expect((await createTaskRequest(viewer.accessToken, ws.id, project.id)).status).toBe(403);
    expect(
      (await patchTaskRequest(viewer.accessToken, ws.id, project.id, task.id, { title: 'X' }))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`)
          .set('Authorization', `Bearer ${viewer.accessToken}`)
      ).status,
    ).toBe(403);
    expect((await getTaskRequest(viewer.accessToken, ws.id, project.id, task.id)).status).toBe(200);

    const implicit = await register('f14-t14-implicit@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: implicit.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    expect((await createTaskRequest(implicit.accessToken, ws.id, project.id)).status).toBe(403);
  });

  it('T15: a task ID from another project is rejected', async () => {
    const { owner, ws, project } = await setup();
    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const task = await makeTask(owner, ws, project);

    const read = await getTaskRequest(owner.accessToken, ws.id, otherProject.id, task.id);
    expect(read.status).toBe(404);
    expect(read.body.error.code).toBe('TASK_NOT_FOUND');
    const patch = await patchTaskRequest(owner.accessToken, ws.id, otherProject.id, task.id, {
      title: 'X',
    });
    expect(patch.status).toBe(404);
  });

  it('T16: guessed workspace and project IDs do not leak data', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);

    const badWorkspace = await getTaskRequest(
      owner.accessToken,
      'guessed-workspace',
      project.id,
      task.id,
    );
    expect(badWorkspace.status).toBe(404);
    expect(badWorkspace.body.error.code).toBe('WORKSPACE_NOT_FOUND');

    const badProject = await getTaskRequest(owner.accessToken, ws.id, 'guessed-project', task.id);
    expect(badProject.status).toBe(404);
    expect(badProject.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  it('T17: archive is readable and idempotent', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    const url = `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`;

    const first = await request(app).post(url).set('Authorization', `Bearer ${owner.accessToken}`);
    expect(first.status).toBe(200);
    const archivedAt = (first.body.data.task as TaskDto).archivedAt;
    expect(archivedAt).not.toBeNull();

    const second = await request(app).post(url).set('Authorization', `Bearer ${owner.accessToken}`);
    expect(second.status).toBe(200);
    expect((second.body.data.task as TaskDto).archivedAt).toBe(archivedAt);

    const read = await getTaskRequest(owner.accessToken, ws.id, project.id, task.id);
    expect((read.body.data.task as TaskDto).archivedAt).toBe(archivedAt);
  });

  it('T18: restore re-enables editing without changing status', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const restore = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/restore`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(restore.status).toBe(200);
    expect((restore.body.data.task as TaskDto).archivedAt).toBeNull();
    expect((restore.body.data.task as TaskDto).statusId).toBe(task.statusId);

    const patch = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      title: 'After restore',
    });
    expect(patch.status).toBe(200);
    expect((patch.body.data.task as TaskDto).title).toBe('After restore');

    const repeat = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/restore`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(repeat.status).toBe(200);
  });

  it('T19: unauthenticated requests are rejected on all endpoints', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    const base = `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`;

    const requests = [
      request(app).get(`${base}/${task.id}`),
      request(app).post(base).send({ title: 'X' }),
      request(app).patch(`${base}/${task.id}`).send({ title: 'X' }),
      request(app).post(`${base}/${task.id}/archive`),
      request(app).post(`${base}/${task.id}/restore`),
    ];
    for (const response of await Promise.all(requests)) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('T20: response DTO has no sensitive fields', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    expect(task).not.toHaveProperty('passwordHash');
    expect(task).not.toHaveProperty('refreshTokenHash');
    expect(task).not.toHaveProperty('createdByUserId');
    expect(task.status).not.toHaveProperty('projectId');
    expect(Object.keys(task.createdBy)).toEqual(['id', 'displayName']);
  });

  it('T23: archived project rejects task mutations but allows reads', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    const archiveProject = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveProject.status).toBe(200);

    const base = `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`;
    expect(
      (
        await request(app)
          .post(base)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send({ title: 'X' })
      ).body.error.code,
    ).toBe('PROJECT_ARCHIVED');
    expect(
      (await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, { title: 'X' })).body
        .error.code,
    ).toBe('PROJECT_ARCHIVED');
    expect(
      (
        await request(app)
          .post(`${base}/${task.id}/archive`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
      ).body.error.code,
    ).toBe('PROJECT_ARCHIVED');
    expect(
      (
        await request(app)
          .post(`${base}/${task.id}/restore`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
      ).body.error.code,
    ).toBe('PROJECT_ARCHIVED');
    expect((await getTaskRequest(owner.accessToken, ws.id, project.id, task.id)).status).toBe(200);
  });

  it('T24: whitespace-only descriptions normalize to null', async () => {
    const { owner, ws, project } = await setup();
    const created = await makeTask(owner, ws, project, { description: '   ' });
    expect(created.description).toBeNull();

    const withText = await makeTask(owner, ws, project, { description: 'Real description' });
    const cleared = await patchTaskRequest(owner.accessToken, ws.id, project.id, withText.id, {
      description: '   ',
    });
    expect(cleared.status).toBe(200);
    expect((cleared.body.data.task as TaskDto).description).toBeNull();
  });

  it('T25: a guest with an explicit contributor role still cannot write tasks', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    const guest = await register('f14-t25-guest@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: guest.user.id, role: 'GUEST', status: 'ACTIVE' },
    });
    await prisma.projectMembership.create({
      data: { projectId: project.id, userId: guest.user.id, role: 'CONTRIBUTOR', status: 'ACTIVE' },
    });

    expect((await getTaskRequest(guest.accessToken, ws.id, project.id, task.id)).status).toBe(200);
    expect((await createTaskRequest(guest.accessToken, ws.id, project.id)).status).toBe(403);
    expect(
      (await patchTaskRequest(guest.accessToken, ws.id, project.id, task.id, { title: 'X' }))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`)
          .set('Authorization', `Bearer ${guest.accessToken}`)
      ).status,
    ).toBe(403);
    expect(await prisma.task.count({ where: { id: task.id, title: 'X' } })).toBe(0);
  });

  it('T26: removed project access and suspended membership take effect immediately', async () => {
    const { ws, project } = await setup();
    const contributor = await register('f14-t26-contributor@example.com');
    const workspaceMembership = await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: contributor.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    const projectMembership = await prisma.projectMembership.create({
      data: {
        projectId: project.id,
        userId: contributor.user.id,
        role: 'CONTRIBUTOR',
        status: 'ACTIVE',
      },
    });
    const created = await makeTask(contributor, ws, project);

    await prisma.projectMembership.update({
      where: { id: projectMembership.id },
      data: { status: 'REMOVED' },
    });
    expect(
      (
        await patchTaskRequest(contributor.accessToken, ws.id, project.id, created.id, {
          title: 'X',
        })
      ).status,
    ).toBe(403);

    await prisma.workspaceMembership.update({
      where: { id: workspaceMembership.id },
      data: { status: 'SUSPENDED' },
    });
    expect(
      (await getTaskRequest(contributor.accessToken, ws.id, project.id, created.id)).status,
    ).toBe(404);
    expect((await createTaskRequest(contributor.accessToken, ws.id, project.id)).status).toBe(404);
  });
});
