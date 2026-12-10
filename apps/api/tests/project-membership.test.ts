import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskLabel.deleteMany();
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

async function register(email: string) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName: 'Member User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string },
  };
}

async function createWorkspace(accessToken: string, name = 'Membership WS') {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({
      name,
      slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 8)}`,
    });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string };
}

async function addWorkspaceMember(
  workspaceId: string,
  userId: string,
  role: string,
  status = 'ACTIVE',
) {
  return prisma.workspaceMembership.create({
    data: {
      workspaceId,
      userId,
      role: role as 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
      status: status as 'ACTIVE' | 'SUSPENDED' | 'REMOVED',
    },
  });
}

async function createProject(accessToken: string, workspaceId: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key: 'MEM', name: 'Member Project', visibility: 'PRIVATE' });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string };
}

describe('project membership (Feature 11)', () => {
  it('adds, lists, updates, and removes a member', async () => {
    const owner = await register('pm-owner@example.com');
    const member = await register('pm-member@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id);

    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: member.user.id, role: 'CONTRIBUTOR' });
    expect(add.status).toBe(201);
    expect(add.body.data.member.role).toBe('CONTRIBUTOR');
    const membershipId = add.body.data.member.id as string;

    const list = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(2);

    const update = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members/${membershipId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'VIEWER' });
    expect(update.status).toBe(200);
    expect(update.body.data.member.role).toBe('VIEWER');

    const remove = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members/${membershipId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(remove.status).toBe(204);

    const detail = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(detail.status).toBe(404);
  });

  it('enforces grant ceiling for non-admin managers', async () => {
    const owner = await register('pm-ceiling-owner@example.com');
    const managerUser = await register('pm-ceiling-manager@example.com');
    const target = await register('pm-ceiling-target@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, managerUser.user.id, 'MEMBER');
    await addWorkspaceMember(ws.id, target.user.id, 'MEMBER');

    // owner creates project; creator becomes manager
    const project = await createProject(owner.accessToken, ws.id);

    // owner grants managerUser as MANAGER
    const addManager = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: managerUser.user.id, role: 'MANAGER' });
    expect(addManager.status).toBe(201);

    // managerUser tries to grant MANAGER to target -> forbidden
    const grant = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${managerUser.accessToken}`)
      .send({ userId: target.user.id, role: 'MANAGER' });
    expect(grant.status).toBe(403);
    expect(grant.body.error.code).toBe('INVALID_PROJECT_ROLE_GRANT');

    // contributor grant works
    const contrib = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${managerUser.accessToken}`)
      .send({ userId: target.user.id, role: 'CONTRIBUTOR' });
    expect(contrib.status).toBe(201);
  });

  it('protects the last manager from non-admin removal', async () => {
    const owner = await register('pm-last-owner@example.com');
    const managerUser = await register('pm-last-manager@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, managerUser.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id);

    const addManager = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: managerUser.user.id, role: 'MANAGER' });
    expect(addManager.status).toBe(201);
    const managerMembershipId = addManager.body.data.member.id as string;

    // Remove the owner's own bootstrap manager row so managerUser becomes the sole manager.
    const list = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const ownerMember = list.body.data.items.find(
      (m: { userId: string; id: string }) => m.userId === owner.user.id,
    );
    const removeOwner = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members/${ownerMember.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(removeOwner.status).toBe(204);

    // Now managerUser is the sole manager; self-removal must be blocked.
    const remove = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members/${managerMembershipId}`)
      .set('Authorization', `Bearer ${managerUser.accessToken}`);
    expect(remove.status).toBe(409);
    expect(remove.body.error.code).toBe('LAST_PROJECT_MANAGER_PROTECTED');
  });

  it('rejects adding a non-workspace-member', async () => {
    const owner = await register('pm-nonws-owner@example.com');
    const outsider = await register('pm-nonws-outsider@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);

    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: outsider.user.id, role: 'VIEWER' });
    expect(add.status).toBe(404);
    expect(add.body.error.code).toBe('PROJECT_MEMBER_NOT_WORKSPACE_MEMBER');
  });

  it('guest with membership can read; without membership cannot', async () => {
    const owner = await register('pm-guest-owner@example.com');
    const guest = await register('pm-guest-user@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, guest.user.id, 'GUEST');
    const project = await createProject(owner.accessToken, ws.id);

    // without membership
    const before = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}`)
      .set('Authorization', `Bearer ${guest.accessToken}`);
    expect(before.status).toBe(404);

    // grant membership
    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: guest.user.id, role: 'VIEWER' });
    expect(add.status).toBe(201);

    const after = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}`)
      .set('Authorization', `Bearer ${guest.accessToken}`);
    expect(after.status).toBe(200);
    expect(after.body.data.access.canManageProject).toBe(false);
  });

  it('revokes access immediately on removal', async () => {
    const owner = await register('pm-revoke-owner@example.com');
    const member = await register('pm-revoke-member@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id);

    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: member.user.id, role: 'CONTRIBUTOR' });
    expect(add.status).toBe(201);
    const membershipId = add.body.data.member.id as string;

    const remove = await request(app)
      .delete(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members/${membershipId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(remove.status).toBe(204);

    const detail = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(detail.status).toBe(404);
  });

  it('returns 404 for cross-tenant membership access', async () => {
    const ownerA = await register('pm-cross-a@example.com');
    const ownerB = await register('pm-cross-b@example.com');
    const wsA = await createWorkspace(ownerA.accessToken);
    const wsB = await createWorkspace(ownerB.accessToken);
    const projectA = await createProject(ownerA.accessToken, wsA.id);

    const list = await request(app)
      .get(`/api/v1/workspaces/${wsB.id}/projects/${projectA.id}/members`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(list.status).toBe(404);
  });

  it('workspace suspension revokes project access', async () => {
    const owner = await register('pm-susp-owner@example.com');
    const member = await register('pm-susp-member@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const wm = await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const project = await createProject(owner.accessToken, ws.id);

    const add = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: member.user.id, role: 'CONTRIBUTOR' });
    expect(add.status).toBe(201);

    // suspend workspace member
    await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/members/${wm.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: 'SUSPENDED' });

    const detail = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(detail.status).toBe(404);
  });
});
