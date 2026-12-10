import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

type ProjectDto = {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
};

async function cleanup(): Promise<void> {
  await prisma.projectMembership.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.project.deleteMany();
  await prisma.workspaceInvitation.deleteMany();
  await prisma.workspaceMembership.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.notification.deleteMany();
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
    .send({ email, password: PASSWORD, displayName: 'Overview User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string },
  };
}

async function createWorkspace(accessToken: string, name = 'Overview WS') {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.workspace as { id: string };
}

async function postProject(
  accessToken: string,
  workspaceId: string,
  body: Record<string, unknown>,
) {
  return request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(body);
}

async function overview(accessToken: string, workspaceId: string, projectId: string) {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/overview`)
    .set('Authorization', `Bearer ${accessToken}`);
}

async function addWorkspaceMember(
  workspaceId: string,
  userId: string,
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
) {
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId, role, status: 'ACTIVE' },
  });
}

describe('project overview (Feature 12)', () => {
  it('T1/T2/T8: returns project, access, member summary, and task summary', async () => {
    const owner = await register('ov-owner@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'ALPHA',
      name: 'Alpha Project',
    });
    expect(projRes.status).toBe(201);
    const project = projRes.body.data.project as ProjectDto;

    const res = await overview(owner.accessToken, ws.id, project.id);
    expect(res.status).toBe(200);
    expect(res.body.data.overview.project.id).toBe(project.id);
    expect(res.body.data.overview.access.canManageProject).toBe(true);
    expect(res.body.data.overview.memberSummary).toEqual({
      activeTotal: 1,
      byRole: { MANAGER: 1, CONTRIBUTOR: 0, VIEWER: 0 },
      removedTotal: 0,
    });
    expect(res.body.data.overview.taskSummary).toEqual({
      available: true,
      total: 0,
      byStatus: {},
      overdue: 0,
      dueSoon: 0,
    });
  });

  it('T3: private project overview is 404 for non-member member, 200 for owner', async () => {
    const owner = await register('ov-priv-owner@example.com');
    const member = await register('ov-priv-member@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'PRIV',
      name: 'Private Project',
      visibility: 'PRIVATE',
    });
    const project = projRes.body.data.project as ProjectDto;

    const denied = await overview(member.accessToken, ws.id, project.id);
    expect(denied.status).toBe(404);

    const allowed = await overview(owner.accessToken, ws.id, project.id);
    expect(allowed.status).toBe(200);
  });

  it('T4: workspace guest without explicit membership gets 404', async () => {
    const owner = await register('ov-guest-owner@example.com');
    const guest = await register('ov-guest@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, guest.user.id, 'GUEST');
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'GUESTP',
      name: 'Guest Project',
      visibility: 'PRIVATE',
    });
    const project = projRes.body.data.project as ProjectDto;

    const res = await overview(guest.accessToken, ws.id, project.id);
    expect(res.status).toBe(404);
  });

  it('T5: cross-workspace id tampering returns 404', async () => {
    const owner = await register('ov-cross-owner@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'CROSS',
      name: 'Cross Project',
    });
    const project = projRes.body.data.project as ProjectDto;

    const otherOwner = await register('ov-cross-other@example.com');
    const otherWs = await createWorkspace(otherOwner.accessToken, 'Other WS');
    const res = await overview(otherOwner.accessToken, otherWs.id, project.id);
    expect(res.status).toBe(404);
  });

  it('T6: archived project overview is readable', async () => {
    const owner = await register('ov-arch-owner@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'ARCH',
      name: 'Arch Project',
    });
    const project = projRes.body.data.project as ProjectDto;

    await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send();

    const res = await overview(owner.accessToken, ws.id, project.id);
    expect(res.status).toBe(200);
    expect(res.body.data.overview.project.status).toBe('ARCHIVED');
  });

  it('T7: viewer access flags are false', async () => {
    const owner = await register('ov-view-owner@example.com');
    const viewer = await register('ov-viewer@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, viewer.user.id, 'MEMBER');
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'VIEW',
      name: 'View Project',
    });
    const project = projRes.body.data.project as ProjectDto;

    // make viewer an explicit project member with VIEWER role
    await prisma.projectMembership.create({
      data: { projectId: project.id, userId: viewer.user.id, role: 'VIEWER', status: 'ACTIVE' },
    });

    const res = await overview(viewer.accessToken, ws.id, project.id);
    expect(res.status).toBe(200);
    expect(res.body.data.overview.access.canManageProject).toBe(false);
    expect(res.body.data.overview.access.canManageMembers).toBe(false);
  });

  it('T10: removed member loses access', async () => {
    const owner = await register('ov-rem-owner@example.com');
    const member = await register('ov-rem-member@example.com');
    const ws = await createWorkspace(owner.accessToken);
    await addWorkspaceMember(ws.id, member.user.id, 'MEMBER');
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'REM',
      name: 'Rem Project',
      visibility: 'PRIVATE',
    });
    const project = projRes.body.data.project as ProjectDto;
    await prisma.projectMembership.create({
      data: {
        projectId: project.id,
        userId: member.user.id,
        role: 'CONTRIBUTOR',
        status: 'ACTIVE',
      },
    });
    await prisma.projectMembership.update({
      where: { projectId_userId: { projectId: project.id, userId: member.user.id } },
      data: { status: 'REMOVED' },
    });

    const res = await overview(member.accessToken, ws.id, project.id);
    expect(res.status).toBe(404);
  });

  it('T11: empty project (no description/dates) renders valid overview', async () => {
    const owner = await register('ov-empty-owner@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'EMPTY',
      name: 'Empty Project',
    });
    const project = projRes.body.data.project as ProjectDto;

    const res = await overview(owner.accessToken, ws.id, project.id);
    expect(res.status).toBe(200);
    expect(res.body.data.overview.project.description).toBeNull();
    expect(res.body.data.overview.project.startDate).toBeNull();
    expect(res.body.data.overview.project.targetDate).toBeNull();
  });

  it('T13: unauthenticated request returns 401', async () => {
    const owner = await register('ov-auth-owner@example.com');
    const ws = await createWorkspace(owner.accessToken);
    const projRes = await postProject(owner.accessToken, ws.id, {
      key: 'AUTH',
      name: 'Auth Project',
    });
    const project = projRes.body.data.project as ProjectDto;

    const res = await request(app).get(
      `/api/v1/workspaces/${ws.id}/projects/${project.id}/overview`,
    );
    expect(res.status).toBe(401);
  });
});
