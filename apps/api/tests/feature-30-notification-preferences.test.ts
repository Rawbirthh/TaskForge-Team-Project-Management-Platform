import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';
const ORIGIN = 'http://localhost:5173';

async function cleanup(): Promise<void> {
  await prisma.outboxEvent.deleteMany();
  await prisma.taskDueDateReminder.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskAttachment.deleteMany();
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

async function registerAndLogin(email: string) {
  const reg = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', ORIGIN)
    .send({ email, password: PASSWORD, displayName: 'F30 User' });
  expect(reg.status).toBe(201);
  return {
    user: reg.body.data.user as { id: string; email: string },
    accessToken: reg.body.data.accessToken as string,
  };
}

describe('Feature 30 notification preferences', () => {
  it('returns defaults and updates preferences for authenticated user', async () => {
    const auth = await registerAndLogin(`f30-${Date.now()}@example.com`);

    const before = await request(app)
      .get('/api/v1/users/me/notification-preferences')
      .set('Authorization', `Bearer ${auth.accessToken}`);
    expect(before.status).toBe(200);
    expect(before.body.data.notificationPreferences).toMatchObject({
      emailTaskAssigned: true,
      emailTaskMention: true,
      emailDueDateReminders: true,
      inAppDueDateReminders: true,
    });

    const put = await request(app)
      .put('/api/v1/users/me/notification-preferences')
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .set('Origin', ORIGIN)
      .send({
        emailTaskAssigned: false,
        emailTaskMention: true,
        emailDueDateReminders: false,
        inAppDueDateReminders: true,
      });
    expect(put.status).toBe(200);
    expect(put.body.data.notificationPreferences.emailTaskAssigned).toBe(false);

    const profile = await request(app)
      .get('/api/v1/users/me/profile')
      .set('Authorization', `Bearer ${auth.accessToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.data.profile.notificationPreferences.emailTaskAssigned).toBe(false);
  });

  it('rejects unauthenticated and invalid payloads', async () => {
    const unauth = await request(app).get('/api/v1/users/me/notification-preferences');
    expect(unauth.status).toBe(401);

    const auth = await registerAndLogin(`f30b-${Date.now()}@example.com`);
    const bad = await request(app)
      .put('/api/v1/users/me/notification-preferences')
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .set('Origin', ORIGIN)
      .send({ emailTaskAssigned: 'nope' });
    expect(bad.status).toBe(400);
  });
});
