import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

type BoardStatus = {
  id: string;
  key: string;
  name: string;
  category: 'TODO' | 'IN_PROGRESS' | 'DONE';
  color: string | null;
  position: number;
};

type BoardCard = {
  id: string;
  key: string;
  title: string;
  statusId: string;
  status: { id: string; key: string; name: string; category: string; color: string | null };
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  startDate: string | null;
  dueDate: string | null;
  estimate: number | null;
  labels: Array<{ id: string; name: string; color: string | null }>;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; displayName: string };
  description?: unknown;
};

type BoardColumn = { status: BoardStatus; total: number; items: BoardCard[]; hasMore: boolean };
type BoardResponse = { projectId: string; limit: number; total: number; columns: BoardColumn[] };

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

async function register(email: string, displayName = 'User') {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; email: string; displayName: string },
  };
}

async function createWorkspace(accessToken: string, name = 'WS') {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return (response.body.data.workspace as { id: string }).id;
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
  return response.body.data.project as { id: string; key: string; status: string };
}

async function getStatuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{
    id: string;
    key: string;
    name: string;
    isActive: boolean;
    position: number;
  }>;
}

async function createLabel(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  name: string,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/labels`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.label as { id: string; name: string };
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
  expect(response.status).toBe(201);
  return response.body.data.task as BoardCard & { description: string | null };
}

async function getBoard(accessToken: string, workspaceId: string, projectId: string, query = '') {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/board${query}`)
    .set('Authorization', `Bearer ${accessToken}`);
}

describe('Feature 17 board', () => {
  it('returns active columns in order with bounded cards, counts, and safe DTOs', async () => {
    const owner = await register('board-owner@example.com', 'Board Owner');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);
    const statuses = await getStatuses(owner.accessToken, workspaceId, project.id);
    const todo = statuses.find((s) => s.key === 'TODO')!;
    const inProgress = statuses.find((s) => s.key === 'IN_PROGRESS')!;
    const done = statuses.find((s) => s.key === 'DONE')!;
    const label = await createLabel(owner.accessToken, workspaceId, project.id, 'backend');

    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Todo task',
      statusId: todo.id,
      priority: 'HIGH',
      labelIds: [label.id],
      dueDate: '2026-06-10',
    });
    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'In progress task',
      statusId: inProgress.id,
      assigneeId: owner.user.id,
    });
    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Done task',
      statusId: done.id,
    });

    const response = await getBoard(owner.accessToken, workspaceId, project.id, '?limit=1');
    expect(response.status).toBe(200);
    const board = response.body.data as BoardResponse;
    expect(board.projectId).toBe(project.id);
    expect(board.limit).toBe(1);
    expect(board.total).toBe(3);
    expect(board.columns.map((c) => c.status.key)).toEqual([
      'BACKLOG',
      'TODO',
      'IN_PROGRESS',
      'REVIEW',
      'DONE',
    ]);
    expect(board.columns.every((c) => c.status.position >= 0)).toBe(true);

    const todoCol = board.columns.find((c) => c.status.id === todo.id)!;
    expect(todoCol.total).toBe(1);
    expect(todoCol.items).toHaveLength(1);
    expect(todoCol.hasMore).toBe(false);
    const card = todoCol.items[0]!;
    expect(card).toMatchObject({
      title: 'Todo task',
      priority: 'HIGH',
      assigneeId: null,
      dueDate: '2026-06-10',
    });
    expect(card.labels).toEqual([{ id: label.id, name: 'backend', color: null }]);
    expect(card).not.toHaveProperty('description');
    expect(card.createdBy).toEqual({ id: owner.user.id, displayName: 'Board Owner' });

    const empty = board.columns.find((c) => c.status.key === 'BACKLOG')!;
    expect(empty.total).toBe(0);
    expect(empty.items).toEqual([]);
    expect(empty.hasMore).toBe(false);
  });

  it('applies filters to items and counts, excludes inactive status tasks, and scopes labels', async () => {
    const owner = await register('filter-owner@example.com');
    const other = await register('filter-other@example.com', 'Other');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);
    const project2 = await createProject(owner.accessToken, workspaceId, {
      key: 'BETA',
      name: 'Beta',
    });
    const statuses = await getStatuses(owner.accessToken, workspaceId, project.id);
    const todo = statuses.find((s) => s.key === 'TODO')!;
    const done = statuses.find((s) => s.key === 'DONE')!;

    // Deactivate REVIEW (IN_PROGRESS still has IN_PROGRESS active). Task is created
    // first because inactive statuses cannot be selected for new tasks.
    const review = statuses.find((s) => s.key === 'REVIEW')!;

    const label = await createLabel(owner.accessToken, workspaceId, project.id, 'backend');
    const foreignLabel = await createLabel(owner.accessToken, workspaceId, project2.id, 'backend');

    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Mine high',
      statusId: todo.id,
      assigneeId: owner.user.id,
      priority: 'HIGH',
      labelIds: [label.id],
      dueDate: '2026-01-01',
    });
    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Unassigned low',
      statusId: todo.id,
      priority: 'LOW',
      dueDate: null,
    });
    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Hidden inactive status',
      statusId: review.id,
      priority: 'HIGH',
      assigneeId: owner.user.id,
      labelIds: [label.id],
    });
    await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Done item',
      statusId: done.id,
      priority: 'HIGH',
      assigneeId: owner.user.id,
      labelIds: [label.id],
    });

    await request(app)
      .patch(
        `/api/v1/workspaces/${workspaceId}/projects/${project.id}/workflow-statuses/${review.id}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ isActive: false })
      .expect(200);

    const filtered = await getBoard(
      owner.accessToken,
      workspaceId,
      project.id,
      `?assigneeId=${owner.user.id}&priority=HIGH&labelId=${label.id}&due=OVERDUE`,
    );
    expect(filtered.status).toBe(200);
    const board = filtered.body.data as BoardResponse;
    expect(board.columns.find((c) => c.status.key === 'REVIEW')).toBeUndefined();
    const todoCol = board.columns.find((c) => c.status.key === 'TODO')!;
    const doneCol = board.columns.find((c) => c.status.key === 'DONE')!;
    expect(todoCol.total).toBe(1);
    expect(todoCol.items.map((t) => t.title)).toEqual(['Mine high']);
    expect(doneCol.total).toBe(0);
    expect(board.total).toBe(1);

    const unassigned = await getBoard(
      owner.accessToken,
      workspaceId,
      project.id,
      '?assigneeId=UNASSIGNED',
    );
    expect(unassigned.status).toBe(200);
    const unassignedBoard = unassigned.body.data as BoardResponse;
    expect(unassignedBoard.total).toBe(1);
    expect(unassignedBoard.columns.flatMap((c) => c.items).map((t) => t.title)).toEqual([
      'Unassigned low',
    ]);

    const foreign = await getBoard(
      owner.accessToken,
      workspaceId,
      project.id,
      `?labelId=${foreignLabel.id}`,
    );
    expect(foreign.status).toBe(200);
    expect((foreign.body.data as BoardResponse).total).toBe(0);

    // Unrelated user outside the workspace gets opaque workspace 404 (existing access contract).
    const denied = await getBoard(other.accessToken, workspaceId, project.id);
    expect(denied.status).toBe(404);
    expect(denied.body.error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('enforces auth/validation and keeps archived projects readable', async () => {
    const owner = await register('auth-owner@example.com');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);

    const noAuth = await request(app).get(
      `/api/v1/workspaces/${workspaceId}/projects/${project.id}/board`,
    );
    expect(noAuth.status).toBe(401);

    const badLimit = await getBoard(owner.accessToken, workspaceId, project.id, '?limit=51');
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');

    const badPriority = await getBoard(
      owner.accessToken,
      workspaceId,
      project.id,
      '?priority=URGENTISH',
    );
    expect(badPriority.status).toBe(400);

    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const archived = await getBoard(owner.accessToken, workspaceId, project.id);
    expect(archived.status).toBe(200);
    expect((archived.body.data as BoardResponse).columns.length).toBeGreaterThan(0);
  });

  it('supports status change via existing task PATCH and reflects result on board', async () => {
    const owner = await register('move-owner@example.com');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);
    const statuses = await getStatuses(owner.accessToken, workspaceId, project.id);
    const todo = statuses.find((s) => s.key === 'TODO')!;
    const inProgress = statuses.find((s) => s.key === 'IN_PROGRESS')!;
    const task = await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Move me',
      statusId: todo.id,
    });

    const patch = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: inProgress.id });
    expect(patch.status).toBe(200);

    const board = await getBoard(owner.accessToken, workspaceId, project.id);
    expect(board.status).toBe(200);
    const data = board.body.data as BoardResponse;
    expect(data.columns.find((c) => c.status.id === todo.id)!.total).toBe(0);
    const inProgressCol = data.columns.find((c) => c.status.id === inProgress.id)!;
    expect(inProgressCol.total).toBe(1);
    expect(inProgressCol.items[0]?.id).toBe(task.id);
  });

  it('seeds defaults for a legacy project with no workflow statuses', async () => {
    const owner = await register('legacy-owner@example.com');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);

    await prisma.projectWorkflowStatus.deleteMany({ where: { projectId: project.id } });

    const response = await getBoard(owner.accessToken, workspaceId, project.id);
    expect(response.status).toBe(200);
    const board = response.body.data as BoardResponse;
    expect(board.columns.map((c) => c.status.key)).toEqual([
      'BACKLOG',
      'TODO',
      'IN_PROGRESS',
      'REVIEW',
      'DONE',
    ]);
  });

  it('moves tasks within and across columns with persisted order and conflict protection', async () => {
    const owner = await register('board-move-owner@example.com');
    const outsider = await register('board-move-outsider@example.com');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);

    const statuses = await getStatuses(owner.accessToken, workspaceId, project.id);
    const todo = statuses.find((s) => s.key === 'TODO')!;
    const inProgress = statuses.find((s) => s.key === 'IN_PROGRESS')!;

    const t1 = await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'T1',
      statusId: todo.id,
    });
    const t2 = await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'T2',
      statusId: todo.id,
    });
    const t3 = await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'T3',
      statusId: todo.id,
    });

    const boardBefore = await getBoard(owner.accessToken, workspaceId, project.id);
    const todoBefore = (boardBefore.body.data as BoardResponse).columns.find(
      (c) => c.status.id === todo.id,
    )!;
    // newest first (top position assigned on create)
    expect(todoBefore.items.map((i) => i.id)).toEqual([t3.id, t2.id, t1.id]);
    const t3UpdatedAt = todoBefore.items.find((i) => i.id === t3.id)!.updatedAt;

    // Move T3 below T1 within same column.
    const moveWithin = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t3.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        statusId: todo.id,
        beforeTaskId: t1.id,
        afterTaskId: null,
        expectedUpdatedAt: t3UpdatedAt,
      });
    expect(moveWithin.status).toBe(200);

    const boardAfterWithin = await getBoard(owner.accessToken, workspaceId, project.id);
    const todoAfterWithin = (boardAfterWithin.body.data as BoardResponse).columns.find(
      (c) => c.status.id === todo.id,
    )!;
    expect(todoAfterWithin.items.map((i) => i.id)).toEqual([t2.id, t1.id, t3.id]);

    // Cross-column move: move T2 to IN_PROGRESS.
    const t2BeforeMove = todoBefore.items.find((i) => i.id === t2.id)!;
    const t2Fresh = (
      await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t2.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
    ).body.data.task as { updatedAt: string; id: string };

    const moveAcross = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t2.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        statusId: inProgress.id,
        beforeTaskId: null,
        afterTaskId: null,
        expectedUpdatedAt: t2Fresh.updatedAt,
      });
    expect(moveAcross.status).toBe(200);
    expect(moveAcross.body.data.task.statusId).toBe(inProgress.id);

    const boardAfterAcross = await getBoard(owner.accessToken, workspaceId, project.id);
    const dataAcross = boardAfterAcross.body.data as BoardResponse;
    expect(dataAcross.columns.find((c) => c.status.id === todo.id)!.items.map((i) => i.id)).toEqual(
      [t1.id, t3.id],
    );
    expect(
      dataAcross.columns.find((c) => c.status.id === inProgress.id)!.items.map((i) => i.id),
    ).toEqual([t2.id]);

    // Stale conflict
    const stale = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t2.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        statusId: todo.id,
        beforeTaskId: null,
        afterTaskId: null,
        expectedUpdatedAt: t2BeforeMove.updatedAt, // stale
      });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('TASK_MOVE_CONFLICT');

    // Unauthenticated
    const unauth = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t1.id}/move`)
      .send({ statusId: inProgress.id, expectedUpdatedAt: t3UpdatedAt });
    expect(unauth.status).toBe(401);

    // Outsider cannot access workspace/project (tenant-safe 404)
    const outsiderMove = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t1.id}/move`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({
        statusId: inProgress.id,
        beforeTaskId: null,
        afterTaskId: null,
        expectedUpdatedAt: (
          await request(app)
            .get(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${t1.id}`)
            .set('Authorization', `Bearer ${owner.accessToken}`)
        ).body.data.task.updatedAt,
      });
    expect(outsiderMove.status).toBe(404);
  });

  it('rejects invalid move targets/anchors and archived moves', async () => {
    const owner = await register('board-move-guard-owner@example.com');
    const workspaceId = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, workspaceId);
    const statuses = await getStatuses(owner.accessToken, workspaceId, project.id);
    const todo = statuses.find((s) => s.key === 'TODO')!;
    const done = statuses.find((s) => s.key === 'DONE')!;
    const task = await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Guarded',
      statusId: todo.id,
    });
    const other = await createTask(owner.accessToken, workspaceId, project.id, {
      title: 'Other',
      statusId: todo.id,
    });

    const board = await getBoard(owner.accessToken, workspaceId, project.id);
    const todoCol = (board.body.data as BoardResponse).columns.find(
      (c) => c.status.id === todo.id,
    )!;
    const taskUpdatedAt = todoCol.items.find((i) => i.id === task.id)!.updatedAt;

    // invalid anchor (same as moved task)
    const badAnchor = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${task.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: todo.id, beforeTaskId: task.id, expectedUpdatedAt: taskUpdatedAt });
    expect(badAnchor.status).toBe(400);
    expect(badAnchor.body.error.code).toBe('TASK_MOVE_INVALID_ANCHOR');

    // inactive/unknown status
    const badStatus = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${task.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: 'not-a-status', expectedUpdatedAt: taskUpdatedAt });
    expect(badStatus.status).toBe(404);

    // archive task then try to move
    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${task.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const archivedTask = (
      await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${task.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
    ).body.data.task as { updatedAt: string };

    const moveArchived = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${task.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: done.id, expectedUpdatedAt: archivedTask.updatedAt });
    expect(moveArchived.status).toBe(409);
    expect(moveArchived.body.error.code).toBe('TASK_ARCHIVED');

    // archived project
    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const otherFresh = (
      await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${other.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
    ).body.data.task as { updatedAt: string };
    const moveInArchivedProject = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${project.id}/tasks/${other.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: done.id, expectedUpdatedAt: otherFresh.updatedAt });
    expect(moveInArchivedProject.status).toBe(409);
    expect(moveInArchivedProject.body.error.code).toBe('PROJECT_ARCHIVED');
  });
});
