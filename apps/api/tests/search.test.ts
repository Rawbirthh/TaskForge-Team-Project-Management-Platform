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

async function register(email: string, displayName = 'Search User') {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; displayName: string },
  };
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
  return response.body.data.project as {
    id: string;
    key: string;
    name: string;
    visibility: string;
  };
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
    statusId: string;
    projectId: string;
    assigneeId: string | null;
    priority: string;
    archivedAt: string | null;
  };
}

describe('workspace search (Feature 31)', () => {
  it('requires auth and rejects missing query/filter', async () => {
    const unauth = await request(app).get('/api/v1/workspaces/ws_1/search');
    expect(unauth.status).toBe(401);

    const owner = await register('owner-search-auth@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'Search WS');

    const missing = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces workspace membership and project/tenant isolation', async () => {
    const ownerA = await register('owner-a@example.com', 'Owner A');
    const ownerB = await register('owner-b@example.com', 'Owner B');
    const member = await register('member-a@example.com', 'Member A');
    const wsA = await createWorkspace(ownerA.accessToken, 'Workspace A', 'workspace-a');
    const wsB = await createWorkspace(ownerB.accessToken, 'Workspace B', 'workspace-b');
    await addMember(wsA.id, member.user.id, 'MEMBER');

    const privateProject = await createProject(ownerA.accessToken, wsA.id, {
      key: 'PRIV',
      name: 'Private Payroll',
      visibility: 'PRIVATE',
    });
    const sharedProject = await createProject(ownerA.accessToken, wsA.id, {
      key: 'PUB',
      name: 'Public Portal',
      visibility: 'WORKSPACE',
    });
    await createProject(ownerB.accessToken, wsB.id, {
      key: 'BPROJ',
      name: 'Beta Secret',
      visibility: 'WORKSPACE',
    });

    const privateStatuses = await listStatuses(ownerA.accessToken, wsA.id, privateProject.id);
    await createTask(ownerA.accessToken, wsA.id, privateProject.id, {
      title: 'Secret payroll task',
      statusId: privateStatuses[0]!.id,
    });
    await createTask(ownerA.accessToken, wsA.id, sharedProject.id, {
      title: 'Portal task',
    });

    const memberRes = await request(app)
      .get(`/api/v1/workspaces/${wsA.id}/search`)
      .query({ q: 'task' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(memberRes.status).toBe(200);
    const titles = memberRes.body.data.tasks.items.map((t: { title: string }) => t.title);
    expect(titles).toContain('Portal task');
    expect(titles).not.toContain('Secret payroll task');
    const projectNames = memberRes.body.data.projects.items.map((p: { name: string }) => p.name);
    expect(projectNames).not.toContain('Private Payroll');

    const crossWorkspace = await request(app)
      .get(`/api/v1/workspaces/${wsB.id}/search`)
      .query({ q: 'Beta' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(crossWorkspace.status).toBe(404);
  });

  it('returns grouped results, supports filters/pagination, and does not leak inaccessible project filter', async () => {
    const owner = await register('owner-grouped@example.com', 'Owner');
    const member = await register('member-grouped@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken, 'Grouped WS');
    await addMember(ws.id, member.user.id, 'MEMBER');

    const project = await createProject(owner.accessToken, ws.id, {
      key: 'ALPHA',
      name: 'Alpha Platform',
      visibility: 'WORKSPACE',
    });
    const other = await createProject(owner.accessToken, ws.id, {
      key: 'BETA',
      name: 'Beta Platform',
      visibility: 'WORKSPACE',
    });
    const privateProject = await createProject(owner.accessToken, ws.id, {
      key: 'HID',
      name: 'Hidden',
      visibility: 'PRIVATE',
    });

    const alphaStatuses = await listStatuses(owner.accessToken, ws.id, project.id);
    const todo = alphaStatuses.find((s) => s.category === 'TODO')!;
    const done = alphaStatuses.find((s) => s.category === 'DONE')!;
    const t1 = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Fix login bug',
      statusId: todo.id,
      priority: 'HIGH',
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Fix logout bug',
      statusId: done.id,
      priority: 'LOW',
    });
    await createTask(owner.accessToken, ws.id, other.id, { title: 'Fix billing bug' });
    await createTask(owner.accessToken, ws.id, privateProject.id, { title: 'Fix hidden bug' });

    const grouped = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search`)
      .query({ q: 'Fix', taskLimit: 2, projectLimit: 10 })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(grouped.status).toBe(200);
    expect(grouped.body.data.query.q).toBe('Fix');
    expect(grouped.body.data.tasks.total).toBe(3); // private project excluded, workspace-visible projects included
    expect(grouped.body.data.tasks.items).toHaveLength(2);
    expect(grouped.body.data.tasks.hasMore).toBe(true);
    expect(grouped.body.data.projects.items.some((p: { key: string }) => p.key === 'ALPHA')).toBe(
      false,
    ); // q=Fix doesn't match project name/key
    const taskKeys = grouped.body.data.tasks.items.map((t: { key: string }) => t.key);
    expect(taskKeys.some((k: string) => typeof k === 'string' && k.length > 0)).toBe(true);
    expect(t1.key.length).toBeGreaterThan(0);

    const filtered = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search/tasks`)
      .query({ q: 'Fix', projectId: project.id, statusCategory: 'TODO', priority: 'HIGH' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.items).toHaveLength(1);
    expect(filtered.body.data.items[0].title).toBe('Fix login bug');
    expect(filtered.body.data.items[0].project.key).toBe('ALPHA');
    expect(filtered.body.data.items[0]).not.toHaveProperty('description');

    // Inaccessible project filter must not leak existence; returns empty result.
    const leaked = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search/tasks`)
      .query({ q: 'Fix', projectId: privateProject.id })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(leaked.status).toBe(200);
    expect(leaked.body.data.items).toHaveLength(0);
    expect(leaked.body.data.total).toBe(0);

    // Project-scoped filters require projectId.
    const badStatus = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search/tasks`)
      .query({ q: 'Fix', statusId: todo.id })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(badStatus.status).toBe(400);

    const badLabel = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search/tasks`)
      .query({ q: 'Fix', labelId: 'lbl_1' })
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(badLabel.status).toBe(400);
  });

  it('escapes LIKE wildcards and supports archived/task state filters', async () => {
    const owner = await register('owner-like@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'Like WS');
    const project = await createProject(owner.accessToken, ws.id, {
      key: 'LIKE',
      name: 'Like Project',
      visibility: 'WORKSPACE',
    });
    const statuses = await listStatuses(owner.accessToken, ws.id, project.id);
    await createTask(owner.accessToken, ws.id, project.id, {
      title: '100% done',
      statusId: statuses[0]!.id,
    });
    await createTask(owner.accessToken, ws.id, project.id, {
      title: '100X done',
      statusId: statuses[0]!.id,
    });
    const archived = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Archived % item',
      statusId: statuses[0]!.id,
    });
    const archiveRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${archived.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveRes.status).toBe(200);

    const wildcard = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search/tasks`)
      .query({ q: '100%' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(wildcard.status).toBe(200);
    const titles = wildcard.body.data.items.map((t: { title: string }) => t.title);
    expect(titles).toEqual(['100% done']);

    const archivedRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/search/tasks`)
      .query({ q: '%', taskState: 'ARCHIVED' })
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archivedRes.status).toBe(200);
    expect(archivedRes.body.data.items).toHaveLength(1);
    expect(archivedRes.body.data.items[0].title).toBe('Archived % item');
  });
});
