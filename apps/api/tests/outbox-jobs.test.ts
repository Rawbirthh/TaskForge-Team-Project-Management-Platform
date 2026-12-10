import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { createNotificationsForRecipients } from '../src/services/notification.service.js';
import { drainNotificationOutboxOnce } from '../src/outbox/notification-outbox-dispatcher.js';
import { handleInvitationEmailSend } from '../src/jobs/handlers/invitation-email.handler.js';
import { handleAttachmentPendingCleanup } from '../src/jobs/handlers/attachment-cleanup.handler.js';
import { mailer } from '../src/lib/mailer.js';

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
  vi.restoreAllMocks();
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

describe('outbox/jobs (F29)', () => {
  it('creates a durable notification fanout outbox row with notification rows', async () => {
    const a = await register('a29@example.com', 'A');
    const b = await register('b29@example.com', 'B');

    const created = await createNotificationsForRecipients([
      {
        recipientUserId: a.user.id,
        actorUserId: b.user.id,
        type: 'TASK_ASSIGNED',
        dedupeKey: 'assign-1',
        payload: { taskKey: 'A-1' },
      },
    ]);

    expect(created).toHaveLength(1);
    const outbox = await prisma.outboxEvent.findMany({
      where: { type: 'NOTIFICATION_REALTIME_FANOUT' },
    });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.status).toBe('PENDING');
    expect((outbox[0]?.payload as { notificationIds: string[] }).notificationIds).toContain(
      created[0]!.id,
    );
  });

  it('drains notification fanout outbox rows idempotently (marks completed)', async () => {
    const a = await register('a29b@example.com', 'A');
    const b = await register('b29b@example.com', 'B');
    await createNotificationsForRecipients([
      {
        recipientUserId: a.user.id,
        actorUserId: b.user.id,
        type: 'TASK_ASSIGNED',
        dedupeKey: 'assign-2',
        payload: {},
      },
    ]);

    const first = await drainNotificationOutboxOnce(10);
    expect(first).toBe(1);
    const after = await prisma.outboxEvent.findMany({
      where: { type: 'NOTIFICATION_REALTIME_FANOUT' },
    });
    expect(after).toHaveLength(1);
    expect(after[0]?.status).toBe('COMPLETED');

    const second = await drainNotificationOutboxOnce(10);
    expect(second).toBe(0);
  });

  it('creates invitation email outbox row in same transaction as invitation create', async () => {
    const owner = await register('owner29@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'Outbox WS');

    const res = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/invitations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'invitee29@example.com', role: 'MEMBER' });
    expect(res.status).toBe(201);

    const invitation = await prisma.workspaceInvitation.findFirstOrThrow({
      where: { workspaceId: ws.id, email: 'invitee29@example.com' },
    });
    const outbox = await prisma.outboxEvent.findMany({ where: { type: 'INVITATION_EMAIL_SEND' } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.dedupeKey).toBe(`invitation-email:${invitation.id}:created`);
    const payload = outbox[0]?.payload as { invitationId: string; email: string };
    expect(payload.invitationId).toBe(invitation.id);
    expect(payload.email).toBe('invitee29@example.com');
    expect(JSON.stringify(payload)).not.toContain('token');
  });

  it('invitation email handler sends for pending invitation and skips accepted', async () => {
    const owner = await register('owner29c@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'Outbox WS2');
    const inviteRes = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/invitations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'invitee29c@example.com', role: 'MEMBER' });
    expect(inviteRes.status).toBe(201);
    const invitation = await prisma.workspaceInvitation.findFirstOrThrow({
      where: { workspaceId: ws.id, email: 'invitee29c@example.com' },
    });

    const spy = vi.spyOn(mailer, 'sendWorkspaceInvitationEmail').mockResolvedValue(undefined);
    await handleInvitationEmailSend({
      v: 1,
      invitationId: invitation.id,
      workspaceId: ws.id,
      email: 'invitee29c@example.com',
      workspaceName: 'Outbox WS2',
      inviterDisplayName: 'Owner',
    });
    expect(spy).toHaveBeenCalledTimes(1);

    await prisma.workspaceInvitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });
    await handleInvitationEmailSend({
      v: 1,
      invitationId: invitation.id,
      workspaceId: ws.id,
      email: 'invitee29c@example.com',
      workspaceName: 'Outbox WS2',
      inviterDisplayName: 'Owner',
    });
    expect(spy).toHaveBeenCalledTimes(1); // no extra send
  });

  it('attachment cleanup handler is idempotent/safe', async () => {
    const result = await handleAttachmentPendingCleanup({
      v: 1,
      trigger: 'MANUAL',
      olderThanMinutes: 1440,
    });
    expect(result).toHaveProperty('deleted');
    expect(typeof result.deleted).toBe('number');
  });
});
