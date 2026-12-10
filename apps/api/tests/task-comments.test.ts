import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskLabel.deleteMany();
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

async function register(email: string, displayName = 'Task User') {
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
  return response.body.data.task as { id: string; commentCount: number };
}

async function addProjectMember(
  ownerToken: string,
  workspaceId: string,
  projectId: string,
  userId: string,
  role = 'CONTRIBUTOR',
) {
  const res = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/members`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ userId, role });
  expect(res.status).toBe(201);
}

describe('task comments (Feature 20)', () => {
  it('creates and lists comments with mentions, pagination, and safe text', async () => {
    const owner = await register('owner@example.com', 'Owner');
    const member = await register('member@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    // Add member to workspace via invitation accept flow? simpler: create membership directly
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await addProjectMember(owner.accessToken, ws.id, project.id, member.user.id, 'CONTRIBUTOR');

    const task = await createTask(owner.accessToken, ws.id, project.id);

    const xss = '<script>alert(1)</script> ðŸ™‚';
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: xss, mentionUserIds: [member.user.id] });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.comment.body).toBe(xss);
    expect(createRes.body.data.comment.mentions).toEqual([
      { id: member.user.id, displayName: 'Member' },
    ]);
    expect(createRes.body.data.comment.isDeleted).toBe(false);
    expect(createRes.body.data.comment.canEdit).toBe(true);

    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments?page=1&limit=20`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.total).toBe(1);
    expect(listRes.body.data.items[0].body).toBe(xss);
    expect(listRes.body.data.items[0].author.displayName).toBe('Owner');
  });

  it('rejects invalid mentions and cross-tenant access', async () => {
    const owner = await register('owner2@example.com', 'Owner');
    const outsider = await register('outsider@example.com', 'Outsider');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id);

    const badMention = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'hi', mentionUserIds: [outsider.user.id] });
    expect(badMention.status).toBe(400);
    expect(badMention.body.error.code).toBe('INVALID_MENTION');

    const denied = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${outsider.accessToken}`);
    expect(denied.status).toBe(404);
  });

  it('edits and soft-deletes comments with permissions', async () => {
    const owner = await register('owner3@example.com', 'Owner');
    const member = await register('member3@example.com', 'Member');
    const viewer = await register('viewer3@example.com', 'Viewer');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id, { visibility: 'PRIVATE' });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: ws.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
        { workspaceId: ws.id, userId: viewer.user.id, role: 'MEMBER', status: 'ACTIVE' },
      ],
    });
    await addProjectMember(owner.accessToken, ws.id, project.id, member.user.id, 'CONTRIBUTOR');
    await addProjectMember(owner.accessToken, ws.id, project.id, viewer.user.id, 'VIEWER');

    const task = await createTask(owner.accessToken, ws.id, project.id);
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ body: 'original', mentionUserIds: [] });
    expect(createRes.status).toBe(201);
    const commentId = createRes.body.data.comment.id as string;

    const viewerCreate = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ body: 'nope', mentionUserIds: [] });
    expect(viewerCreate.status).toBe(403);

    const editByOther = await request(app)
      .patch(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'hijack' });
    expect(editByOther.status).toBe(403);

    const editRes = await request(app)
      .patch(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ body: 'edited' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.comment.body).toBe('edited');
    expect(editRes.body.data.comment.editedAt).toBeTruthy();

    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.comment.isDeleted).toBe(true);
    expect(deleteRes.body.data.comment.body).toBeNull();

    const listRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items[0].isDeleted).toBe(true);
    expect(listRes.body.data.items[0].body).toBeNull();
  });

  it('supports reactions and blocks reactions on deleted/archived comments', async () => {
    const owner = await register('owner4@example.com', 'Owner');
    const member = await register('member4@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await addProjectMember(owner.accessToken, ws.id, project.id, member.user.id, 'CONTRIBUTOR');

    const task = await createTask(owner.accessToken, ws.id, project.id);
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'react to me', mentionUserIds: [] });
    const commentId = createRes.body.data.comment.id as string;

    const addRes = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}/reactions`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ emoji: '👍' });
    expect(addRes.status).toBe(200);
    expect(addRes.status).toBe(200);
    expect(addRes.body.data.reactions).toEqual([
      {
        emoji: '👍',
        count: 1,
        reactedByCurrentUser: true,
        reactors: [{ id: member.user.id, displayName: 'Member' }],
      },
    ]);

    const addAgain = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}/reactions`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ emoji: '👍' });
    expect(addAgain.status).toBe(200);
    expect(addAgain.body.data.reactions[0].count).toBe(1);

    const removeRes = await request(app)
      .delete(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}/reactions/${encodeURIComponent('👍')}`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(removeRes.status).toBe(200);
    expect(removeRes.body.data.reactions).toEqual([]);

    const badEmoji = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}/reactions`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ emoji: 'nope' });
    expect(badEmoji.status).toBe(400);

    await request(app)
      .delete(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const reactDeleted = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}/reactions`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ emoji: '👍' });
    expect(reactDeleted.status).toBe(409);
  });
});
