import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.workspaceAuditLog.deleteMany();
  await prisma.taskChecklistItem.deleteMany();
  await prisma.projectTemplateTaskChecklistItem.deleteMany();
  await prisma.projectTemplateTaskDefinitionLabel.deleteMany();
  await prisma.projectTemplateTaskDefinition.deleteMany();
  await prisma.projectTemplateLabel.deleteMany();
  await prisma.projectTemplateWorkflowStatus.deleteMany();
  await prisma.projectTemplate.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskDependency.deleteMany();
  await prisma.taskDueDateReminder.deleteMany();
  await prisma.taskRecurrenceInstance.deleteMany();
  await prisma.taskRecurrenceLabel.deleteMany();
  await prisma.taskRecurrence.deleteMany();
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

async function register(email: string, displayName: string) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(res.status).toBe(201);
  return res.body.data.accessToken as string;
}

async function createWorkspace(token: string, name: string, slug: string) {
  const res = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${token}`)
    .set('Origin', 'http://localhost:5173')
    .send({ name, slug });
  expect(res.status).toBe(201);
  return res.body.data.workspace as { id: string; name: string; slug: string };
}

describe('Feature 39: administrative audit log', () => {
  it('records settings changes and enforces admin-only, workspace-scoped access', async () => {
    const owner = await register('owner-f39@example.com', 'Owner');
    const member = await register('member-f39@example.com', 'Member');
    const outsider = await register('outsider-f39@example.com', 'Outsider');
    const ws = await createWorkspace(owner, 'F39 WS', 'f39-ws');
    const otherWs = await createWorkspace(outsider, 'Other WS', 'f39-other');

    // Add member to workspace.
    const invite = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/invitations`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'member-f39@example.com', role: 'MEMBER' });
    expect(invite.status).toBe(201);

    // Accept invitation as member.
    // We cannot recover raw token from the created invitation; create membership directly for test setup.
    await prisma.workspaceMembership.upsert({
      where: {
        workspaceId_userId: {
          workspaceId: ws.id,
          userId: (
            await prisma.user.findUniqueOrThrow({
              where: { email: 'member-f39@example.com' },
              select: { id: true },
            })
          ).id,
        },
      },
      update: { role: 'MEMBER', status: 'ACTIVE' },
      create: {
        workspaceId: ws.id,
        userId: (
          await prisma.user.findUniqueOrThrow({
            where: { email: 'member-f39@example.com' },
            select: { id: true },
          })
        ).id,
        role: 'MEMBER',
        status: 'ACTIVE',
      },
    });

    // Sensitive action: update workspace settings.
    const updateRes = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'F39 Renamed' });
    expect(updateRes.status).toBe(200);

    // Member cannot view audit logs.
    const memberList = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/audit-logs`)
      .set('Authorization', `Bearer ${member}`);
    expect(memberList.status).toBe(403);

    // Non-member gets 404 (no leak).
    const outsiderList = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/audit-logs`)
      .set('Authorization', `Bearer ${outsider}`);
    expect(outsiderList.status).toBe(404);

    // Owner can view audit logs and sees settings event.
    const ownerList = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/audit-logs`)
      .set('Authorization', `Bearer ${owner}`);
    expect(ownerList.status).toBe(200);
    const items = ownerList.body.data.items as Array<Record<string, unknown>>;
    expect(items.some((i) => i.action === 'WORKSPACE_SETTINGS_UPDATED')).toBe(true);
    expect(items.some((i) => i.action === 'WORKSPACE_INVITATION_CREATED')).toBe(true);
    // The list call itself records AUDIT_LOG_VIEWED (persisted after the query).
    const viewedCount = await prisma.workspaceAuditLog.count({
      where: { workspaceId: ws.id, action: 'AUDIT_LOG_VIEWED' },
    });
    expect(viewedCount).toBeGreaterThanOrEqual(1);

    // Redaction: invitation metadata must not expose raw token.
    const inviteEvent = items.find((i) => i.action === 'WORKSPACE_INVITATION_CREATED') as
      { metadata?: Record<string, unknown> } | undefined;
    expect(inviteEvent?.metadata).toBeTruthy();
    expect(JSON.stringify(inviteEvent?.metadata)).not.toContain('tokenHash');
    expect(JSON.stringify(inviteEvent?.metadata)).not.toContain('token');
    expect(
      String((inviteEvent?.metadata as { inviteeEmailMasked?: string }).inviteeEmailMasked ?? ''),
    ).toContain('***');

    // Cross-workspace isolation: other workspace logs do not include this workspace's events.
    const otherList = await request(app)
      .get(`/api/v1/workspaces/${otherWs.id}/audit-logs`)
      .set('Authorization', `Bearer ${outsider}`);
    expect(otherList.status).toBe(200);
    const otherItems = otherList.body.data.items as Array<Record<string, unknown>>;
    expect(otherItems.every((i) => i.workspaceId !== ws.id)).toBe(true);
  });

  it('does not create audit row for failed sensitive action (ownership transfer wrong password)', async () => {
    const owner = await register('owner2-f39@example.com', 'Owner2');
    await register('admin2-f39@example.com', 'Admin2');
    const ws = await createWorkspace(owner, 'F39 WS2', 'f39-ws2');

    // Create admin membership directly.
    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin2-f39@example.com' },
      select: { id: true },
    });
    const adminMembership = await prisma.workspaceMembership.create({
      data: { workspaceId: ws.id, userId: adminUser.id, role: 'ADMIN', status: 'ACTIVE' },
      select: { id: true },
    });

    const before = await prisma.workspaceAuditLog.count({
      where: { workspaceId: ws.id, action: 'WORKSPACE_OWNERSHIP_TRANSFERRED' },
    });

    const badTransfer = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/ownership/transfer`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ targetMembershipId: adminMembership.id, currentPassword: 'wrong-password' });
    expect(badTransfer.status).toBe(400);

    const after = await prisma.workspaceAuditLog.count({
      where: { workspaceId: ws.id, action: 'WORKSPACE_OWNERSHIP_TRANSFERRED' },
    });
    expect(after).toBe(before);
  });
});
