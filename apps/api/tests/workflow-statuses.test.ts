import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

type WorkflowStatusDto = {
  id: string;
  projectId: string;
  key: string;
  name: string;
  category: 'TODO' | 'IN_PROGRESS' | 'DONE';
  color: string | null;
  position: number;
  isActive: boolean;
};

async function cleanup(): Promise<void> {
  // Self-referential FK (parent_task_id) requires deleting child tasks first.
  await prisma.taskAttachment.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
  await prisma.task.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectWorkflowStatus.deleteMany();
  await prisma.project.deleteMany();
  await prisma.projectMembership.deleteMany();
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
    .send({ email, password: PASSWORD, displayName: 'WS User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string },
  };
}

async function createWorkspace(accessToken: string, name = 'WS', slug?: string) {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send(slug ? { name, slug } : { name });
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

function listStatuses(accessToken: string, workspaceId: string, projectId: string) {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
}

describe('workflow statuses (Feature 13)', () => {
  it('T1: new project gets the five default statuses in order', async () => {
    const owner = await register('f13-t1@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const response = await listStatuses(owner.accessToken, ws.id, project.id);
    expect(response.status).toBe(200);
    const items = response.body.data.items as WorkflowStatusDto[];
    expect(items.map((s) => s.key)).toEqual(['BACKLOG', 'TODO', 'IN_PROGRESS', 'REVIEW', 'DONE']);
    expect(items.map((s) => s.category)).toEqual([
      'TODO',
      'TODO',
      'IN_PROGRESS',
      'IN_PROGRESS',
      'DONE',
    ]);
  });

  it('T2: lazy backfill is idempotent', async () => {
    const owner = await register('f13-t2@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    // remove all statuses manually to trigger backfill
    // Self-referential FK (parent_task_id) requires deleting child tasks first.
    await prisma.taskAttachment.deleteMany();
    await prisma.taskActivity.deleteMany();
    await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
    await prisma.taskAttachment.deleteMany();
    await prisma.task.deleteMany();
    await prisma.projectWorkflowStatus.deleteMany({ where: { projectId: project.id } });

    const first = await listStatuses(owner.accessToken, ws.id, project.id);
    expect(first.status).toBe(200);
    expect((first.body.data.items as WorkflowStatusDto[]).length).toBe(5);

    const second = await listStatuses(owner.accessToken, ws.id, project.id);
    expect(second.status).toBe(200);
    expect((second.body.data.items as WorkflowStatusDto[]).length).toBe(5);
  });

  it('T3: authorized manager creates a status', async () => {
    const owner = await register('f13-t3@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const response = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'blocked', name: 'Blocked', category: 'TODO', color: '#ef4444' });
    expect(response.status).toBe(201);
    const status = response.body.data.status as WorkflowStatusDto;
    expect(status.key).toBe('BLOCKED');
    expect(status.name).toBe('Blocked');
    expect(status.category).toBe('TODO');
    expect(status.color).toBe('#ef4444');
  });

  it('T4: duplicate key/name rejected', async () => {
    const owner = await register('f13-t4@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const dupKey = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'TODO', name: 'Duplicate Key', category: 'TODO' });
    expect(dupKey.status).toBe(409);
    expect(dupKey.body.error.code).toBe('WORKFLOW_STATUS_KEY_TAKEN');

    const dupName = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'UNIQUEKEY', name: 'To Do', category: 'TODO' });
    expect(dupName.status).toBe(409);
    expect(dupName.body.error.code).toBe('WORKFLOW_STATUS_NAME_TAKEN');
  });

  it('T5: invalid key/name/category rejected', async () => {
    const owner = await register('f13-t5@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const badKey = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: '1BAD', name: 'Bad', category: 'TODO' });
    expect(badKey.status).toBe(400);

    const emptyName = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'VALID', name: '   ', category: 'TODO' });
    expect(emptyName.status).toBe(400);

    const badCat = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'VALID2', name: 'Valid2', category: 'BLOCKED' });
    expect(badCat.status).toBe(400);
  });

  it('T6: update name/category/color/isActive; key immutable', async () => {
    const owner = await register('f13-t6@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const created = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'BLOCKED', name: 'Blocked', category: 'TODO' });
    const statusId = created.body.data.status.id as string;

    const updated = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${statusId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        name: 'Blocked (renamed)',
        category: 'IN_PROGRESS',
        color: '#111111',
        isActive: false,
      });
    expect(updated.status).toBe(200);
    const s = updated.body.data.status as WorkflowStatusDto;
    expect(s.name).toBe('Blocked (renamed)');
    expect(s.category).toBe('IN_PROGRESS');
    expect(s.color).toBe('#111111');
    expect(s.isActive).toBe(false);
    expect(s.key).toBe('BLOCKED');
  });

  it('T7: update removing last active TODO/DONE rejected', async () => {
    const owner = await register('f13-t7@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    // deactivate all but one TODO? We have BACKLOG and TODO as TODO. Deactivate BACKLOG ok.
    const list = await listStatuses(owner.accessToken, ws.id, project.id);
    const items = list.body.data.items as WorkflowStatusDto[];
    const todoItems = items.filter((s) => s.category === 'TODO' && s.isActive);

    // deactivate all but the last active TODO
    for (let i = 0; i < todoItems.length - 1; i++) {
      await request(app)
        .patch(
          `/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${todoItems[i]!.id}`,
        )
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ isActive: false });
    }

    // now try to deactivate the last active TODO
    const lastTodo = todoItems[todoItems.length - 1]!;
    const res = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${lastTodo.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('WORKFLOW_STATUS_MINIMUM_REQUIRED');
  });

  it('T8: reorder with complete list', async () => {
    const owner = await register('f13-t8@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const list = await listStatuses(owner.accessToken, ws.id, project.id);
    const items = list.body.data.items as WorkflowStatusDto[];
    const reversed = [...items].reverse().map((s) => s.id);

    const res = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/reorder`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusIds: reversed });
    expect(res.status).toBe(200);

    const after = await listStatuses(owner.accessToken, ws.id, project.id);
    const afterItems = after.body.data.items as WorkflowStatusDto[];
    expect(afterItems.map((s) => s.id)).toEqual(reversed);
  });

  it('T9: reorder partial/invalid list rejected', async () => {
    const owner = await register('f13-t9@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const list = await listStatuses(owner.accessToken, ws.id, project.id);
    const items = list.body.data.items as WorkflowStatusDto[];

    const partial = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/reorder`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusIds: [items[0]!.id] });
    expect(partial.status).toBe(400);
    expect(partial.body.error.code).toBe('INVALID_REORDER_LIST');

    const dup = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/reorder`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusIds: [items[0]!.id, items[0]!.id] });
    expect(dup.status).toBe(400);
  });

  it('T10: delete unused status', async () => {
    const owner = await register('f13-t10@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const created = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'TEMP', name: 'Temp', category: 'IN_PROGRESS' });
    const statusId = created.body.data.status.id as string;

    const del = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${statusId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    expect(del.status).toBe(204);
  });

  it('T21: delete without a request body succeeds (no migration target)', async () => {
    const owner = await register('f13-t21@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const created = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'TEMPNOBODY', name: 'Temp No Body', category: 'IN_PROGRESS' });
    const statusId = created.body.data.status.id as string;

    // No .send({}) — supertest sends no body, so req.body is undefined.
    const del = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${statusId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(del.status).toBe(204);
  });

  it('T11: delete last active TODO/DONE rejected', async () => {
    const owner = await register('f13-t11@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const list = await listStatuses(owner.accessToken, ws.id, project.id);
    const items = list.body.data.items as WorkflowStatusDto[];
    const doneItem = items.find((s) => s.category === 'DONE' && s.isActive)!;

    const del = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${doneItem.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('WORKFLOW_STATUS_MINIMUM_REQUIRED');
  });

  it('T14: non-manager cannot mutate', async () => {
    const owner = await register('f13-t14o@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    // create a member user
    const memberUser = await register('f13-t14m@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: memberUser.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    // implicit member reads WORKSPACE project; but project is WORKSPACE by default

    const createRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${memberUser.accessToken}`)
      .send({ key: 'X', name: 'X', category: 'TODO' });
    expect(createRes.status).toBe(403);
  });

  it('T15: non-reader gets 404', async () => {
    const owner = await register('f13-t15o@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id, { visibility: 'PRIVATE' });

    const guestUser = await register('f13-t15g@example.com');
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: guestUser.user.id, role: 'GUEST', status: 'ACTIVE' },
    });

    const res = await listStatuses(guestUser.accessToken, ws.id, project.id);
    expect(res.status).toBe(404);
  });

  it('T16: archived project rejects mutations, list allowed', async () => {
    const owner = await register('f13-t16@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    const list = await listStatuses(owner.accessToken, ws.id, project.id);
    expect(list.status).toBe(200);

    const createRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'X', name: 'X', category: 'TODO' });
    expect(createRes.status).toBe(409);
    expect(createRes.body.error.code).toBe('PROJECT_ARCHIVED');
  });

  it('T17: unauthenticated rejected', async () => {
    const owner = await register('f13-t17@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const res = await request(app).get(
      `/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`,
    );
    expect(res.status).toBe(401);
  });

  it('T18: cross-project/cross-workspace guessed IDs rejected', async () => {
    const owner = await register('f13-t18@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const otherWs = await createWorkspace(owner.accessToken, 'Other');
    const res = await listStatuses(owner.accessToken, otherWs.id, project.id);
    expect(res.status).toBe(404);
  });

  it('T19: status count cap enforced', async () => {
    const owner = await register('f13-t19@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    // create up to 50 total (already 5 default) -> 45 more
    for (let i = 0; i < 45; i++) {
      const r = await request(app)
        .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ key: `S${i}`, name: `Status ${i}`, category: 'IN_PROGRESS' });
      expect(r.status).toBe(201);
    }

    const overflow = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'OVERFLOW', name: 'Overflow', category: 'IN_PROGRESS' });
    expect(overflow.status).toBe(409);
    expect(overflow.body.error.code).toBe('WORKFLOW_STATUS_LIMIT_REACHED');
  });

  it('T20: DTO has no sensitive fields', async () => {
    const owner = await register('f13-t20@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const res = await listStatuses(owner.accessToken, ws.id, project.id);
    expect(res.status).toBe(200);
    const item = (res.body.data.items as WorkflowStatusDto[])[0]!;
    expect(item).not.toHaveProperty('passwordHash');
    expect(item).not.toHaveProperty('refreshTokenHash');
    expect(item).toHaveProperty('key');
    expect(item).toHaveProperty('category');
  });

  async function setupStatusWithTask(email: string) {
    const owner = await register(email);
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    const statuses = (await listStatuses(owner.accessToken, ws.id, project.id)).body.data
      .items as WorkflowStatusDto[];
    const review = statuses.find((s) => s.key === 'REVIEW')!;
    const done = statuses.find((s) => s.key === 'DONE')!;
    const taskResponse = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Status deletion fixture', statusId: review.id });
    expect(taskResponse.status).toBe(201);
    return {
      owner,
      ws,
      project,
      review,
      done,
      taskId: (taskResponse.body.data.task as { id: string }).id,
    };
  }

  it('T21: deleting a status with tasks and no migration target is rejected (F14 contract)', async () => {
    const { owner, ws, project, review, taskId } = await setupStatusWithTask('f13-t21@example.com');

    const response = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${review.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WORKFLOW_STATUS_IN_USE');

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { statusId: true },
    });
    expect(task?.statusId).toBe(review.id);
    expect(await prisma.projectWorkflowStatus.count({ where: { id: review.id } })).toBe(1);
  });

  it('T22: deleting a status with tasks migrates them to a valid active target (F14 contract)', async () => {
    const { owner, ws, project, review, done, taskId } =
      await setupStatusWithTask('f13-t22@example.com');

    const response = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/workflow-statuses/${review.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ migrateToStatusId: done.id });
    expect(response.status).toBe(204);

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { statusId: true },
    });
    expect(task?.statusId).toBe(done.id);
    expect(await prisma.projectWorkflowStatus.count({ where: { id: review.id } })).toBe(0);
  });
});
