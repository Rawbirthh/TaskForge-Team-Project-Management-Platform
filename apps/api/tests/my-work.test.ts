import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskDueDateReminder.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.outboxEvent.deleteMany();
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
  await prisma.userNotificationPreference.deleteMany();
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

async function register(email: string, displayName: string, timeZone = 'UTC') {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(response.status).toBe(201);
  const accessToken = response.body.data.accessToken as string;
  const user = response.body.data.user as { id: string; displayName: string };
  if (timeZone !== 'UTC') {
    await prisma.user.update({ where: { id: user.id }, data: { timeZone } });
  }
  return { accessToken, user };
}

async function createWorkspace(accessToken: string, name: string, slug?: string) {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send(slug ? { name, slug } : { name });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string; slug: string };
}

async function addMember(
  workspaceId: string,
  userId: string,
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
) {
  return prisma.workspaceMembership.create({
    data: { workspaceId, userId, role, status: 'ACTIVE' },
    select: { id: true },
  });
}

async function createProject(
  accessToken: string,
  workspaceId: string,
  body: Record<string, unknown>,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; key: string; name: string };
}

async function listStatuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{
    id: string;
    key: string;
    category: 'TODO' | 'IN_PROGRESS' | 'DONE';
  }>;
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
  return response.body.data.task as {
    id: string;
    key: string;
    title: string;
    projectId: string;
    assigneeId: string | null;
    status: { category: string };
    dueDate: string | null;
  };
}

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

describe('My Work dashboard (Feature 32)', () => {
  it('requires auth, active workspace membership, and validates query', async () => {
    const unauth = await request(app).get('/api/v1/workspaces/ws_1/me/tasks');
    expect(unauth.status).toBe(401);

    const owner = await register('owner-mywork@example.com', 'Owner');
    const outsider = await register('outsider-mywork@example.com', 'Outsider');
    const ws = await createWorkspace(owner.accessToken, 'My Work WS');

    const forbidden = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect(forbidden.status).toBe(404); // workspace access resolves as not found for non-members

    const bad = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'NOPE' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const conflict = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ view: 'OVERDUE', statusCategory: 'DONE' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(conflict.status).toBe(400);
  });

  it('returns assigned/watching/created scopes with project access isolation and no leakage', async () => {
    const owner = await register('owner-scope@example.com', 'Owner');
    const member = await register('member-scope@example.com', 'Member');
    const other = await register('other-scope@example.com', 'Other');
    const ws = await createWorkspace(owner.accessToken, 'Scope WS');
    await addMember(ws.id, member.user.id, 'MEMBER');
    await addMember(ws.id, other.user.id, 'MEMBER');

    const shared = await createProject(owner.accessToken, ws.id, { key: 'SHRD', name: 'Shared' });
    const privateProject = await createProject(owner.accessToken, ws.id, {
      key: 'PRIV',
      name: 'Private',
      visibility: 'PRIVATE',
    });
    await prisma.projectMembership.create({
      data: {
        projectId: shared.id,
        userId: member.user.id,
        role: 'CONTRIBUTOR',
        status: 'ACTIVE',
      },
    });

    const statuses = await listStatuses(owner.accessToken, ws.id, shared.id);
    const privateStatuses = await listStatuses(owner.accessToken, ws.id, privateProject.id);

    const assignedToMember = await createTask(owner.accessToken, ws.id, shared.id, {
      title: 'Assigned to member',
      statusId: statuses[0]!.id,
      assigneeId: member.user.id,
    });
    await createTask(member.accessToken, ws.id, shared.id, {
      title: 'Created by member',
      statusId: statuses[0]!.id,
    });
    const watchedTask = await createTask(owner.accessToken, ws.id, shared.id, {
      title: 'Watched by member',
      statusId: statuses[0]!.id,
    });
    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${shared.id}/tasks/${watchedTask.id}/watch`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(200);

    // Inaccessible private project task: create watcher row for member directly to simulate
    // historical relation; query must still exclude because project access is revoked.
    const hidden = await createTask(owner.accessToken, ws.id, privateProject.id, {
      title: 'Private hidden',
      statusId: privateStatuses[0]!.id,
    });
    await prisma.taskWatcher.create({
      data: {
        workspaceId: ws.id,
        projectId: privateProject.id,
        taskId: hidden.id,
        userId: member.user.id,
      },
    });

    const assignedRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'ASSIGNED' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(assignedRes.status).toBe(200);
    const assignedTitles = assignedRes.body.data.items.map((t: { title: string }) => t.title);
    expect(assignedTitles).toContain('Assigned to member');
    expect(assignedTitles).not.toContain('Private hidden');
    expect(assignedTitles).not.toContain('Created by member');
    expect(assignedRes.body.data.items[0].project.key).toBe('SHRD');
    expect(assignedRes.body.data.items[0]).not.toHaveProperty('description');

    const watchingRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'WATCHING' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(watchingRes.status).toBe(200);
    expect(watchingRes.body.data.items.map((t: { title: string }) => t.title)).toEqual([
      'Watched by member',
    ]);
    expect(watchingRes.body.data.items[0].isWatching).toBe(true);

    const createdRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'CREATED' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(createdRes.status).toBe(200);
    expect(createdRes.body.data.items.map((t: { title: string }) => t.title)).toContain(
      'Created by member',
    );

    // inaccessible projectId filter returns empty (no existence leak)
    const filtered = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'ASSIGNED', projectId: privateProject.id })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.items).toEqual([]);
    expect(filtered.body.data.total).toBe(0);

    // inaccessible watching scope also excludes historical watcher row
    const watchingHidden = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'WATCHING' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(watchingHidden.body.data.items.map((t: { title: string }) => t.title)).not.toContain(
      'Private hidden',
    );

    // sanity: owner can see private task in created scope (has access)
    const ownerCreated = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'CREATED' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(ownerCreated.body.data.items.map((t: { title: string }) => t.title)).toContain(
      'Private hidden',
    );
    // assignedToMember was created by owner in shared project; created scope includes owner-created tasks.
    expect(ownerCreated.body.data.items.map((t: { id: string }) => t.id)).toContain(
      assignedToMember.id,
    );
  });

  it('computes overdue/due-soon using actor timezone and excludes DONE; supports pagination and summary', async () => {
    const owner = await register('owner-due@example.com', 'Owner', 'UTC');
    const ws = await createWorkspace(owner.accessToken, 'Due WS');
    const project = await createProject(owner.accessToken, ws.id, { key: 'DUE', name: 'Due' });
    const statuses = await listStatuses(owner.accessToken, ws.id, project.id);
    const todo = statuses.find((s) => s.category === 'TODO')!;
    const done = statuses.find((s) => s.category === 'DONE')!;

    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const inThree = new Date(now);
    inThree.setUTCDate(inThree.getUTCDate() + 3);
    const inTen = new Date(now);
    inTen.setUTCDate(inTen.getUTCDate() + 10);

    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Overdue',
      statusId: todo.id,
      assigneeId: owner.user.id,
      dueDate: ymd(yesterday),
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Due soon',
      statusId: todo.id,
      assigneeId: owner.user.id,
      dueDate: ymd(inThree),
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Later',
      statusId: todo.id,
      assigneeId: owner.user.id,
      dueDate: ymd(inTen),
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Done overdue',
      statusId: done.id,
      assigneeId: owner.user.id,
      dueDate: ymd(yesterday),
    });

    const overdue = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'ASSIGNED', view: 'OVERDUE' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(overdue.status).toBe(200);
    expect(overdue.body.data.items.map((t: { title: string }) => t.title)).toEqual(['Overdue']);
    expect(overdue.body.data.items[0].dueState).toBe('OVERDUE');

    const dueSoon = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'ASSIGNED', view: 'DUE_SOON' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(dueSoon.status).toBe(200);
    expect(dueSoon.body.data.items.map((t: { title: string }) => t.title)).toEqual(['Due soon']);
    expect(dueSoon.body.data.summary.overdueCount).toBe(1);
    expect(dueSoon.body.data.summary.dueSoonCount).toBe(1);

    const completed = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'ASSIGNED', view: 'COMPLETED' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(completed.status).toBe(200);
    expect(completed.body.data.items.map((t: { title: string }) => t.title)).toEqual([
      'Done overdue',
    ]);

    const page1 = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/me/tasks`)
      .query({ scope: 'ASSIGNED', limit: 1, page: 1, sort: 'updatedAt', direction: 'desc' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(1);
    expect(page1.body.data.total).toBe(4);
    expect(page1.body.data.hasMore).toBe(true);
  });
});
