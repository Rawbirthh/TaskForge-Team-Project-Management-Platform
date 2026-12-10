import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { createNotificationsForRecipients } from '../src/services/notification.service.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.outboxEvent.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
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
    user: response.body.data.user as { id: string; displayName: string; email: string },
  };
}

async function createWorkspace(accessToken: string, name = 'WS') {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string; name: string };
}

async function createProject(accessToken: string, workspaceId: string, key = 'ALPHA') {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key, name: `Project ${key}` });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; name: string };
}

async function createTask(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Notify task' });
  expect(response.status).toBe(201);
  return response.body.data.task as { id: string; key: string };
}

describe('notifications', () => {
  it('requires auth for list and unread count', async () => {
    const list = await request(app).get('/api/v1/notifications');
    const count = await request(app).get('/api/v1/notifications/unread-count');
    expect(list.status).toBe(401);
    expect(count.status).toBe(401);
  });

  it('lists only recipient notifications and marks read / mark all read', async () => {
    const userA = await register('a@example.com', 'Alice');
    const userB = await register('b@example.com', 'Bob');

    await createNotificationsForRecipients([
      {
        recipientUserId: userA.user.id,
        actorUserId: userB.user.id,
        type: 'TASK_ASSIGNED',
        workspaceId: null,
        projectId: null,
        taskId: null,
        commentId: null,
        invitationId: null,
        dedupeKey: 'n1',
        payload: { taskKey: 'ALPHA-1' },
      },
      {
        recipientUserId: userA.user.id,
        actorUserId: userB.user.id,
        type: 'TASK_WATCHED_UPDATE',
        dedupeKey: 'n2',
        payload: { taskKey: 'ALPHA-2' },
      },
      {
        recipientUserId: userB.user.id,
        actorUserId: userA.user.id,
        type: 'TASK_ASSIGNED',
        dedupeKey: 'n3',
        payload: { taskKey: 'ALPHA-3' },
      },
    ]);

    const listA = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data.items).toHaveLength(2);
    expect(listA.body.data.nextCursor).toBeNull();
    expect(listA.body.data.unreadCount).toBe(2);
    expect(
      listA.body.data.items.every(
        (n: { recipientUserId: string }) => n.recipientUserId === userA.user.id,
      ),
    ).toBe(true);

    const listB = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${userB.accessToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data.items).toHaveLength(1);
    expect(listB.body.data.unreadCount).toBe(1);

    const notificationId = listA.body.data.items[0].id as string;
    const markOne = await request(app)
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({});
    expect(markOne.status).toBe(200);
    expect(markOne.body.data.notification.readAt).toBeTruthy();
    expect(markOne.body.data.unreadCount).toBe(1);

    const markOneAgain = await request(app)
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({});
    expect(markOneAgain.status).toBe(200);
    expect(markOneAgain.body.data.unreadCount).toBe(1);

    const markAll = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({});
    expect(markAll.status).toBe(200);
    expect(markAll.body.data.unreadCount).toBe(0);

    const countA = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(countA.status).toBe(200);
    expect(countA.body.data.unreadCount).toBe(0);
  });

  it('does not allow reading another users notification', async () => {
    const userA = await register('a2@example.com', 'Alice');
    const userB = await register('b2@example.com', 'Bob');

    const [created] = await createNotificationsForRecipients([
      {
        recipientUserId: userA.user.id,
        actorUserId: userB.user.id,
        type: 'TASK_ASSIGNED',
        dedupeKey: 'other-user',
        payload: {},
      },
    ]);

    const res = await request(app)
      .patch(`/api/v1/notifications/${created!.id}/read`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({});
    expect(res.status).toBe(404);
  });

  it('dedupes notifications by recipient + dedupeKey', async () => {
    const userA = await register('a3@example.com', 'Alice');
    const userB = await register('b3@example.com', 'Bob');

    await createNotificationsForRecipients([
      {
        recipientUserId: userA.user.id,
        actorUserId: userB.user.id,
        type: 'TASK_MENTION',
        dedupeKey: 'same-key',
        payload: { x: 1 },
      },
    ]);
    await createNotificationsForRecipients([
      {
        recipientUserId: userA.user.id,
        actorUserId: userB.user.id,
        type: 'TASK_MENTION',
        dedupeKey: 'same-key',
        payload: { x: 2 },
      },
    ]);

    const list = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);
  });

  it('creates a mention notification for an eligible mentioned user', async () => {
    const owner = await register('owner@example.com', 'Owner');
    const member = await register('member@example.com', 'Member');
    const workspace = await createWorkspace(owner.accessToken, 'Acme');
    const project = await createProject(owner.accessToken, workspace.id, 'NOTI');
    const task = await createTask(owner.accessToken, workspace.id, project.id);

    // Add member to workspace and project
    const invite = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/invitations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: member.user.email, role: 'MEMBER' });
    expect(invite.status).toBe(201);

    // Accept invitation via DB to keep test focused (email token not exposed)
    const invitation = await prisma.workspaceInvitation.findFirstOrThrow({
      where: { workspaceId: workspace.id, email: member.user.email.toLowerCase() },
    });
    // Create membership directly for test setup simplicity
    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await prisma.workspaceInvitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date(), acceptedUserId: member.user.id },
    });
    await prisma.projectMembership.create({
      data: {
        projectId: project.id,
        userId: member.user.id,
        role: 'CONTRIBUTOR',
        status: 'ACTIVE',
      },
    });

    const comment = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'Hello @member', mentionUserIds: [member.user.id] });
    expect(comment.status).toBe(201);

    const list = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(
      list.body.data.items.some(
        (n: { type: string; actor?: { id: string } }) =>
          n.type === 'TASK_MENTION' && n.actor?.id === owner.user.id,
      ),
    ).toBe(true);
  });
});
