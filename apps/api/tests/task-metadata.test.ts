import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

interface TaskDto {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  createdBy: { id: string; displayName: string };
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  estimate: number | null;
  labels: Array<{ id: string; name: string; color: string | null }>;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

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

function base(workspaceId: string, projectId: string) {
  return `/api/v1/workspaces/${workspaceId}/projects/${projectId}`;
}

function createTaskRequest(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  body: Record<string, unknown> = {},
) {
  return request(app)
    .post(`${base(workspaceId, projectId)}/tasks`)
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
    .get(`${base(workspaceId, projectId)}/tasks/${taskId}`)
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
    .patch(`${base(workspaceId, projectId)}/tasks/${taskId}`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
}

async function makeTask(
  owner: { accessToken: string },
  ws: { id: string },
  project: { id: string },
  body: Record<string, unknown> = {},
): Promise<TaskDto> {
  const response = await createTaskRequest(owner.accessToken, ws.id, project.id, body);
  expect(response.status).toBe(201);
  return response.body.data.task as TaskDto;
}

async function createLabel(
  accessToken: string,
  workspaceId: string,
  projectId: string,
  name = 'bug',
  color: string | null = '#ef4444',
): Promise<LabelDto> {
  const response = await request(app)
    .post(`${base(workspaceId, projectId)}/labels`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name, color });
  expect(response.status).toBe(201);
  return response.body.data.label as LabelDto;
}

async function addMember(
  workspaceId: string,
  projectId: string,
  email: string,
  options: {
    workspaceRole?: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
    workspaceStatus?: 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
    projectRole?: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER';
    projectStatus?: 'ACTIVE' | 'REMOVED';
  } = {},
) {
  const user = await register(email);
  await prisma.workspaceMembership.create({
    data: {
      workspaceId,
      userId: user.user.id,
      role: options.workspaceRole ?? 'MEMBER',
      status: options.workspaceStatus ?? 'ACTIVE',
    },
  });
  if (options.projectRole) {
    await prisma.projectMembership.create({
      data: {
        projectId,
        userId: user.user.id,
        role: options.projectRole,
        status: options.projectStatus ?? 'ACTIVE',
      },
    });
  }
  return user;
}

async function setup() {
  const owner = await register(`f15-${Math.random().toString(36).slice(2)}@example.com`);
  const ws = await createWorkspace(owner.accessToken);
  const project = await createProject(owner.accessToken, ws.id);
  return { owner, ws, project };
}

describe('task metadata (Feature 15)', () => {
  it('T1: create with all metadata returns a complete DTO', async () => {
    const { owner, ws, project } = await setup();
    const assignee = await addMember(ws.id, project.id, 'f15-t1-assignee@example.com', {
      projectRole: 'CONTRIBUTOR',
    });
    const label = await createLabel(owner.accessToken, ws.id, project.id);

    const task = await makeTask(owner, ws, project, {
      title: 'Full metadata',
      assigneeId: assignee.user.id,
      priority: 'HIGH',
      startDate: '2026-03-01',
      dueDate: '2026-03-10',
      estimate: 5,
      labelIds: [label.id],
    });

    expect(task.assigneeId).toBe(assignee.user.id);
    expect(task.assignee).toEqual({ id: assignee.user.id, displayName: 'Task User' });
    expect(task.priority).toBe('HIGH');
    expect(task.startDate).toBe('2026-03-01');
    expect(task.dueDate).toBe('2026-03-10');
    expect(task.estimate).toBe(5);
    expect(task.labels).toEqual([{ id: label.id, name: 'bug', color: '#ef4444' }]);

    const read = await getTaskRequest(owner.accessToken, ws.id, project.id, task.id);
    expect(read.status).toBe(200);
    expect(read.body.data.task).toEqual(task);
  });

  it('T2: omitted metadata defaults safely', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    expect(task.priority).toBe('MEDIUM');
    expect(task.assigneeId).toBeNull();
    expect(task.assignee).toBeNull();
    expect(task.startDate).toBeNull();
    expect(task.dueDate).toBeNull();
    expect(task.estimate).toBeNull();
    expect(task.labels).toEqual([]);
  });

  it('T3: each metadata field can be patched independently', async () => {
    const { owner, ws, project } = await setup();
    const assignee = await addMember(ws.id, project.id, 'f15-t3-assignee@example.com', {
      projectRole: 'CONTRIBUTOR',
    });
    const labelA = await createLabel(owner.accessToken, ws.id, project.id, 'alpha');
    const labelB = await createLabel(owner.accessToken, ws.id, project.id, 'beta');
    const task = await makeTask(owner, ws, project);

    const patches: Array<[Record<string, unknown>, (t: TaskDto) => void]> = [
      [{ priority: 'URGENT' }, (t) => expect(t.priority).toBe('URGENT')],
      [{ assigneeId: assignee.user.id }, (t) => expect(t.assigneeId).toBe(assignee.user.id)],
      [{ startDate: '2026-01-02' }, (t) => expect(t.startDate).toBe('2026-01-02')],
      [{ dueDate: '2026-01-20' }, (t) => expect(t.dueDate).toBe('2026-01-20')],
      [{ estimate: 8 }, (t) => expect(t.estimate).toBe(8)],
      [
        { labelIds: [labelA.id, labelB.id] },
        (t) => expect(t.labels.map((l) => l.name)).toEqual(['alpha', 'beta']),
      ],
    ];
    for (const [index, [body, assert]] of patches.entries()) {
      const response = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, body);
      expect(response.status, `patch ${index}: ${JSON.stringify(response.body)}`).toBe(200);
      assert(response.body.data.task as TaskDto);
    }
    const final = await getTaskRequest(owner.accessToken, ws.id, project.id, task.id);
    expect(final.body.data.task).toMatchObject({
      priority: 'URGENT',
      assigneeId: assignee.user.id,
      startDate: '2026-01-02',
      dueDate: '2026-01-20',
      estimate: 8,
    });
  });

  it('T4: nullable fields and labelIds clear with null / empty array', async () => {
    const { owner, ws, project } = await setup();
    const assignee = await addMember(ws.id, project.id, 'f15-t4-assignee@example.com', {
      projectRole: 'CONTRIBUTOR',
    });
    const label = await createLabel(owner.accessToken, ws.id, project.id);
    const task = await makeTask(owner, ws, project, {
      assigneeId: assignee.user.id,
      startDate: '2026-04-01',
      dueDate: '2026-04-05',
      estimate: 3,
      labelIds: [label.id],
    });

    const response = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      assigneeId: null,
      startDate: null,
      dueDate: null,
      estimate: null,
      labelIds: [],
    });
    expect(response.status).toBe(200);
    const cleared = response.body.data.task as TaskDto;
    expect(cleared.assigneeId).toBeNull();
    expect(cleared.assignee).toBeNull();
    expect(cleared.startDate).toBeNull();
    expect(cleared.dueDate).toBeNull();
    expect(cleared.estimate).toBeNull();
    expect(cleared.labels).toEqual([]);
  });

  it('T5: unassign then reassign an eligible member', async () => {
    const { owner, ws, project } = await setup();
    const assignee = await addMember(ws.id, project.id, 'f15-t5-assignee@example.com', {
      projectRole: 'CONTRIBUTOR',
    });
    const task = await makeTask(owner, ws, project, { assigneeId: assignee.user.id });

    const unassigned = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      assigneeId: null,
    });
    expect((unassigned.body.data.task as TaskDto).assigneeId).toBeNull();
    const reassigned = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      assigneeId: assignee.user.id,
    });
    expect(reassigned.status).toBe(200);
    expect((reassigned.body.data.task as TaskDto).assigneeId).toBe(assignee.user.id);
  });

  it('T6: estimate boundary values 0 and 100 are accepted', async () => {
    const { owner, ws, project } = await setup();
    expect((await makeTask(owner, ws, project, { estimate: 0 })).estimate).toBe(0);
    expect((await makeTask(owner, ws, project, { estimate: 100 })).estimate).toBe(100);
  });

  it('T7: all four priority values persist as machine values', async () => {
    const { owner, ws, project } = await setup();
    for (const priority of ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const) {
      const task = await makeTask(owner, ws, project, { priority });
      expect(task.priority).toBe(priority);
    }
  });

  it('T9: archived tasks and projects reject metadata writes', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project, { priority: 'HIGH' });
    await request(app)
      .post(`${base(ws.id, project.id)}/tasks/${task.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const archivedTask = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      priority: 'LOW',
    });
    expect(archivedTask.status).toBe(409);
    expect(archivedTask.body.error.code).toBe('TASK_ARCHIVED');
    const archivedLabels = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      labelIds: [],
    });
    expect(archivedLabels.status).toBe(409);
    expect(archivedLabels.body.error.code).toBe('TASK_ARCHIVED');

    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const archivedProject = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      priority: 'LOW',
    });
    expect(archivedProject.status).toBe(409);
    expect(archivedProject.body.error.code).toBe('PROJECT_ARCHIVED');
  });

  it('T10: viewers and guests cannot write task metadata', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);
    const viewer = await addMember(ws.id, project.id, 'f15-t10-viewer@example.com', {
      projectRole: 'VIEWER',
    });
    const guest = await addMember(ws.id, project.id, 'f15-t10-guest@example.com', {
      workspaceRole: 'GUEST',
      projectRole: 'CONTRIBUTOR',
    });

    for (const actor of [viewer, guest]) {
      expect(
        (
          await patchTaskRequest(actor.accessToken, ws.id, project.id, task.id, {
            priority: 'URGENT',
          })
        ).status,
      ).toBe(403);
      expect((await createTaskRequest(actor.accessToken, ws.id, project.id, {})).status).toBe(403);
    }
    expect((await getTaskRequest(viewer.accessToken, ws.id, project.id, task.id)).status).toBe(200);
  });

  it('T12: ineligible assignees are rejected with one uniform error', async () => {
    const { owner, ws } = await setup();
    const project = await createProject(owner.accessToken, ws.id, {
      key: 'PRIV',
      name: 'Private',
      visibility: 'PRIVATE',
    });
    const otherWsUser = await register('f15-t12-other-ws@example.com');
    const otherWs = await createWorkspace(otherWsUser.accessToken, 'OTHER');
    await createProject(otherWsUser.accessToken, otherWs.id, { key: 'OTHR', name: 'Other' });

    const nonMember = await addMember(ws.id, project.id, 'f15-t12-nonmember@example.com');
    const removed = await addMember(ws.id, project.id, 'f15-t12-removed@example.com', {
      projectRole: 'CONTRIBUTOR',
      projectStatus: 'REMOVED',
    });
    const suspended = await addMember(ws.id, project.id, 'f15-t12-suspended@example.com', {
      projectRole: 'CONTRIBUTOR',
      workspaceStatus: 'SUSPENDED',
    });
    const guest = await addMember(ws.id, project.id, 'f15-t12-guest@example.com', {
      workspaceRole: 'GUEST',
      projectRole: 'CONTRIBUTOR',
    });
    const viewer = await addMember(ws.id, project.id, 'f15-t12-viewer@example.com', {
      projectRole: 'VIEWER',
    });

    for (const userId of [
      otherWsUser.user.id,
      nonMember.user.id,
      removed.user.id,
      suspended.user.id,
      guest.user.id,
      viewer.user.id,
    ]) {
      const response = await createTaskRequest(owner.accessToken, ws.id, project.id, {
        assigneeId: userId,
      });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_ASSIGNEE');
    }
  });

  it('T13: an unknown assignee ID is rejected', async () => {
    const { owner, ws, project } = await setup();
    const response = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      assigneeId: 'does-not-exist',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_ASSIGNEE');
  });

  it('T14: labels from another project or workspace are rejected', async () => {
    const { owner, ws, project } = await setup();
    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const otherLabel = await createLabel(owner.accessToken, ws.id, otherProject.id, 'foreign');

    const foreign = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      labelIds: [otherLabel.id],
    });
    expect(foreign.status).toBe(400);
    expect(foreign.body.error.code).toBe('INVALID_LABEL');

    const other = await register('f15-t14-other@example.com');
    const otherWs = await createWorkspace(other.accessToken, 'OTHER');
    const otherWsProject = await createProject(other.accessToken, otherWs.id, {
      key: 'GAMMA',
      name: 'Gamma',
    });
    const crossWorkspaceLabel = await createLabel(
      other.accessToken,
      otherWs.id,
      otherWsProject.id,
      'cross',
    );
    const cross = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      labelIds: [crossWorkspaceLabel.id],
    });
    expect(cross.status).toBe(400);
    expect(cross.body.error.code).toBe('INVALID_LABEL');
  });

  it('T15: duplicate and unknown label IDs are rejected', async () => {
    const { owner, ws, project } = await setup();
    const label = await createLabel(owner.accessToken, ws.id, project.id);

    const duplicate = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      labelIds: [label.id, label.id],
    });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error.code).toBe('VALIDATION_ERROR');

    const unknown = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      labelIds: ['missing-label'],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('INVALID_LABEL');
  });

  it('T16: more than 20 labels on a task is rejected', async () => {
    const { owner, ws, project } = await setup();
    const ids = Array.from({ length: 21 }, (_, index) => `label-${index}`);
    const response = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      labelIds: ids,
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('T17: valid date-only values including a leap day persist unchanged', async () => {
    const { owner, ws, project } = await setup();
    const normal = await makeTask(owner, ws, project, {
      startDate: '2026-02-28',
      dueDate: '2026-03-01',
    });
    expect(normal.startDate).toBe('2026-02-28');
    expect(normal.dueDate).toBe('2026-03-01');

    const leap = await makeTask(owner, ws, project, {
      startDate: '2028-02-29',
      dueDate: '2028-03-01',
    });
    expect(leap.startDate).toBe('2028-02-29');
  });

  it('T18: impossible dates and wrong formats are rejected', async () => {
    const { owner, ws, project } = await setup();
    for (const startDate of [
      '2026-02-30',
      '2026-1-1',
      '2026-01-01T00:00:00Z',
      'not-a-date',
      '0999-12-31',
    ]) {
      const response = await createTaskRequest(owner.accessToken, ws.id, project.id, {
        startDate,
      });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('T19: due date before start date is rejected on create and patch', async () => {
    const { owner, ws, project } = await setup();
    const created = await createTaskRequest(owner.accessToken, ws.id, project.id, {
      startDate: '2026-05-10',
      dueDate: '2026-05-01',
    });
    expect(created.status).toBe(400);
    expect(created.body.error.code).toBe('VALIDATION_ERROR');

    const task = await makeTask(owner, ws, project, { startDate: '2026-05-10' });
    const patched = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      dueDate: '2026-05-01',
    });
    expect(patched.status).toBe(400);
    expect(patched.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('T20: clearing one side of a date pair is allowed', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project, {
      startDate: '2026-06-01',
      dueDate: '2026-06-10',
    });
    const cleared = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      dueDate: null,
    });
    expect(cleared.status).toBe(200);
    expect((cleared.body.data.task as TaskDto).startDate).toBe('2026-06-01');
    expect((cleared.body.data.task as TaskDto).dueDate).toBeNull();
  });

  it('T21: invalid estimate values are rejected', async () => {
    const { owner, ws, project } = await setup();
    for (const estimate of [-1, 101, 1.5, '3']) {
      const response = await createTaskRequest(owner.accessToken, ws.id, project.id, { estimate });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('T22: invalid priority values are rejected', async () => {
    const { owner, ws, project } = await setup();
    for (const priority of ['CRITICAL', 'urgent', 'Urgent', 1]) {
      const response = await createTaskRequest(owner.accessToken, ws.id, project.id, { priority });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('T24: DTO has no sensitive fields and labels are sorted', async () => {
    const { owner, ws, project } = await setup();
    const zeta = await createLabel(owner.accessToken, ws.id, project.id, 'zeta');
    const alpha = await createLabel(owner.accessToken, ws.id, project.id, 'alpha');
    const task = await makeTask(owner, ws, project, { labelIds: [zeta.id, alpha.id] });

    expect(task.labels.map((label) => label.name)).toEqual(['alpha', 'zeta']);
    expect(task).not.toHaveProperty('passwordHash');
    expect(task).not.toHaveProperty('refreshTokenHash');
    expect(task).not.toHaveProperty('createdByUserId');
    expect(task.assignee).toBeNull();
  });

  it('T25: cross-project and cross-workspace task IDs do not leak data', async () => {
    const { owner, ws, project } = await setup();
    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const task = await makeTask(owner, ws, project);

    expect((await getTaskRequest(owner.accessToken, ws.id, otherProject.id, task.id)).status).toBe(
      404,
    );
    expect(
      (
        await patchTaskRequest(owner.accessToken, ws.id, otherProject.id, task.id, {
          priority: 'LOW',
        })
      ).status,
    ).toBe(404);
    expect(
      (await getTaskRequest(owner.accessToken, 'guessed-workspace', project.id, task.id)).status,
    ).toBe(404);
  });

  it('T26: a former assignee stays visible but loses access and cannot be re-assigned', async () => {
    const { owner, ws } = await setup();
    // A PRIVATE project is required: an active workspace member still reads a
    // WORKSPACE-visibility project implicitly under the F11 policy.
    const project = await createProject(owner.accessToken, ws.id, {
      key: 'PRIV',
      name: 'Private',
      visibility: 'PRIVATE',
    });
    const assignee = await addMember(ws.id, project.id, 'f15-t26-assignee@example.com', {
      projectRole: 'CONTRIBUTOR',
    });
    const task = await makeTask(owner, ws, project, { assigneeId: assignee.user.id });

    const membership = await prisma.projectMembership.findUniqueOrThrow({
      where: { projectId_userId: { projectId: project.id, userId: assignee.user.id } },
    });
    await prisma.projectMembership.update({
      where: { id: membership.id },
      data: { status: 'REMOVED' },
    });

    const read = await getTaskRequest(owner.accessToken, ws.id, project.id, task.id);
    expect((read.body.data.task as TaskDto).assignee?.id).toBe(assignee.user.id);
    expect((await getTaskRequest(assignee.accessToken, ws.id, project.id, task.id)).status).toBe(
      404,
    );
    // Editing other metadata must work even when the stored assignee is now ineligible.
    const unchangedAssignee = await patchTaskRequest(
      owner.accessToken,
      ws.id,
      project.id,
      task.id,
      {
        priority: 'LOW',
        assigneeId: assignee.user.id,
      },
    );
    expect(unchangedAssignee.status).toBe(200);
    expect((unchangedAssignee.body.data.task as TaskDto).assignee?.id).toBe(assignee.user.id);
    const cleared = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      assigneeId: null,
    });
    expect(cleared.status).toBe(200);
    const reassign = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      assigneeId: assignee.user.id,
    });
    expect(reassign.status).toBe(400);
    expect(reassign.body.error.code).toBe('INVALID_ASSIGNEE');
  });

  it('T28: the database rejects task/label links with a mismatched project', async () => {
    const { owner, ws, project } = await setup();
    const otherProject = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta',
    });
    const task = await makeTask(owner, ws, project);
    const label = await createLabel(owner.accessToken, ws.id, otherProject.id, 'foreign');

    await expect(
      prisma.taskLabel.create({
        data: { taskId: task.id, labelId: label.id, projectId: otherProject.id },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.taskLabel.create({
        data: { taskId: task.id, labelId: label.id, projectId: project.id },
      }),
    ).rejects.toThrow();
  });

  it('T30: unauthenticated and revoked sessions cannot write metadata', async () => {
    const { owner, ws, project } = await setup();
    const task = await makeTask(owner, ws, project);

    const guestRequest = await patchTaskRequest('', ws.id, project.id, task.id, {
      priority: 'LOW',
    });
    expect(guestRequest.status).toBe(401);

    await prisma.session.updateMany({
      where: { userId: owner.user.id },
      data: { revokedAt: new Date() },
    });
    const revoked = await patchTaskRequest(owner.accessToken, ws.id, project.id, task.id, {
      priority: 'LOW',
    });
    expect(revoked.status).toBe(401);
  });
});
