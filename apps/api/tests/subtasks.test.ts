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
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  startDate: string | null;
  dueDate: string | null;
  estimate: number | null;
  labels: Array<{ id: string; name: string; color: string | null }>;
  parentTaskId: string | null;
  parent: { id: string; key: string; title: string; archivedAt: string | null } | null;
  subtaskProgress: { total: number; completed: number };
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type StatusDto = { id: string; key: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE' };

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskLabel.deleteMany();
  // Self-referential FK (parent_task_id) requires deleting child tasks first.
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

async function register(email: string) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName: 'Task User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; displayName: string },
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

async function createTask(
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

async function getTask(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  taskId: string,
) {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`)
    .set('Authorization', `Bearer ${accessToken}`);
}

async function setup() {
  const owner = await register(`f19-${Math.random().toString(36).slice(2)}@example.com`);
  const ws = await createWorkspace(owner.accessToken);
  const project = await createProject(owner.accessToken, ws.id);
  return { owner, ws, project };
}

describe('subtasks (Feature 19)', () => {
  it('creates a subtask under a parent task and returns parent/progress on detail', async () => {
    const { owner, ws, project } = await setup();
    const parent = await createTask(owner.accessToken, ws.id, project.id, { title: 'Parent' });
    const child = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child',
      parentTaskId: parent.id,
    });

    expect(child.parentTaskId).toBe(parent.id);
    expect(child.subtaskProgress).toEqual({ total: 0, completed: 0 });

    const parentRes = await getTask(owner.accessToken, ws.id, project.id, parent.id);
    expect(parentRes.status).toBe(200);
    expect(parentRes.body.data.task.subtaskProgress).toEqual({ total: 1, completed: 0 });

    const childRes = await getTask(owner.accessToken, ws.id, project.id, child.id);
    expect(childRes.status).toBe(200);
    expect(childRes.body.data.task.parent).toEqual({
      id: parent.id,
      key: parent.key,
      title: 'Parent',
      archivedAt: null,
    });
  });

  it('rejects cross-project parent IDs (no tenant/project leak)', async () => {
    const { owner, ws, project } = await setup();
    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const foreignParent = await createTask(owner.accessToken, ws.id, otherProject.id, {
      title: 'Foreign parent',
    });

    const res = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Child', parentTaskId: foreignParent.id });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('TASK_NOT_FOUND');
  });

  it('rejects subtask creation under archived parent and enforces depth 1', async () => {
    const { owner, ws, project } = await setup();
    const parent = await createTask(owner.accessToken, ws.id, project.id, { title: 'Parent' });
    const child = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child',
      parentTaskId: parent.id,
    });

    const nested = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Grandchild', parentTaskId: child.id });
    expect(nested.status).toBe(400);
    expect(nested.body.error.code).toBe('INVALID_PARENT_TASK');

    const archive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${parent.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archive.status).toBe(200);

    const underArchived = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Child 2', parentTaskId: parent.id });
    expect(underArchived.status).toBe(409);
    expect(underArchived.body.error.code).toBe('PARENT_TASK_ARCHIVED');
  });

  it('lists subtasks with bounded pagination and computes progress excluding archived subtasks', async () => {
    const { owner, ws, project } = await setup();
    const st = await statuses(owner.accessToken, ws.id, project.id);
    const done = st.find((s) => s.category === 'DONE');
    expect(done).toBeTruthy();

    const parent = await createTask(owner.accessToken, ws.id, project.id, { title: 'Parent' });
    const child1 = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child 1',
      parentTaskId: parent.id,
    });
    const child2 = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child 2',
      parentTaskId: parent.id,
    });
    const child3 = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child 3',
      parentTaskId: parent.id,
    });

    // Mark child1 done
    const doneRes = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${child1.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: done!.id });
    expect(doneRes.status).toBe(200);

    // Archive child2 (excluded from progress)
    const archive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${child2.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archive.status).toBe(200);

    const list = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${parent.id}/subtasks?page=1&limit=2&archived=ACTIVE`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.parentTaskId).toBe(parent.id);
    expect(list.body.data.total).toBe(2); // child1, child3 active
    expect(list.body.data.page).toBe(1);
    expect(list.body.data.limit).toBe(2);
    expect(list.body.data.items).toHaveLength(2);
    expect(list.body.data.items.map((t: { id: string }) => t.id)).toEqual([child1.id, child3.id]); // createdAt asc
    expect(list.body.data.progress).toEqual({ total: 2, completed: 1 }); // excludes archived child2

    const all = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${parent.id}/subtasks?archived=ALL`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(all.status).toBe(200);
    expect(all.body.data.total).toBe(3);
  });

  it('archiving parent does not cascade to children and children remain accessible', async () => {
    const { owner, ws, project } = await setup();
    const parent = await createTask(owner.accessToken, ws.id, project.id, { title: 'Parent' });
    const child = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child',
      parentTaskId: parent.id,
    });

    const archiveParent = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${parent.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveParent.status).toBe(200);

    const childRes = await getTask(owner.accessToken, ws.id, project.id, child.id);
    expect(childRes.status).toBe(200);
    expect(childRes.body.data.task.archivedAt).toBeNull();
    expect(childRes.body.data.task.parentTaskId).toBe(parent.id);
    expect(childRes.body.data.task.parent.archivedAt).not.toBeNull();

    // child can still be archived/restored normally
    const archiveChild = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${child.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveChild.status).toBe(200);
  });

  it('enforces authz/tenant isolation for subtask endpoints', async () => {
    const { owner, ws, project } = await setup();
    const parent = await createTask(owner.accessToken, ws.id, project.id, { title: 'Parent' });

    const other = await register(`f19-other-${Math.random().toString(36).slice(2)}@example.com`);
    const otherWs = await createWorkspace(other.accessToken, 'Other WS');

    // other workspace member cannot read subtasks in foreign workspace/project
    const cross = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${parent.id}/subtasks`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect([403, 404]).toContain(cross.status);

    // unauthenticated
    const unauth = await request(app).get(
      `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${parent.id}/subtasks`,
    );
    expect(unauth.status).toBe(401);

    // cannot create subtask in foreign workspace
    const createCross = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ title: 'x', parentTaskId: parent.id });
    expect([403, 404]).toContain(createCross.status);

    // sanity: other workspace is isolated
    expect(otherWs.id).not.toBe(ws.id);
  });

  it('does not allow reparenting via PATCH (unknown field ignored, parent unchanged)', async () => {
    const { owner, ws, project } = await setup();
    const p1 = await createTask(owner.accessToken, ws.id, project.id, { title: 'P1' });
    const p2 = await createTask(owner.accessToken, ws.id, project.id, { title: 'P2' });
    const child = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Child',
      parentTaskId: p1.id,
    });

    const res = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${child.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ parentTaskId: p2.id });
    // Zod strips unknown keys; body becomes empty -> VALIDATION_ERROR "At least one task field is required"
    expect(res.status).toBe(400);

    const after = await getTask(owner.accessToken, ws.id, project.id, child.id);
    expect(after.body.data.task.parentTaskId).toBe(p1.id);
  });
});
