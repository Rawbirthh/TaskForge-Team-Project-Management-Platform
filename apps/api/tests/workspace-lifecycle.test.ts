import { promises as fs } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { prisma } from '../src/lib/prisma.js';
import { buildExportObjectKey } from '../src/services/workspace-export.service.js';

const app = createApp();
const PASSWORD = 'password123456';
const createdFiles: string[] = [];

async function cleanup(): Promise<void> {
  await prisma.workspaceExport.deleteMany();
  await prisma.outboxEvent.deleteMany();
  await prisma.workspaceAuditLog.deleteMany();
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
  await Promise.all(
    createdFiles.splice(0).map(async (file) => {
      await fs.rm(file, { force: true });
    }),
  );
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

async function register(email: string, password = PASSWORD) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password, displayName: 'User' });
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; email: string },
  };
}

async function createWorkspace(accessToken: string, name = 'Lifecycle WS', slug?: string) {
  const response = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send(slug ? { name, slug } : { name });
  return response.body.data.workspace as { id: string; slug: string; name: string };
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

describe('workspace lifecycle hardening (F40/F41)', () => {
  it('enforces owner-only lifecycle/export access and hides workspace from outsiders', async () => {
    const owner = await register('wl-owner@example.com');
    const admin = await register('wl-admin@example.com');
    const outsider = await register('wl-outsider@example.com');
    const ws = await createWorkspace(owner.accessToken, 'Lifecycle WS', 'lifecycle-ws');
    await addMember(ws.id, admin.user.id, 'ADMIN');

    const ownerLifecycle = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/lifecycle`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(ownerLifecycle.status).toBe(200);
    expect(ownerLifecycle.body.data.lifecycle).toMatchObject({
      status: 'ACTIVE',
      deletionRequestedAt: null,
      deletionScheduledFor: null,
    });

    const adminArchive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/archive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ confirm: true });
    expect(adminArchive.status).toBe(403);

    const adminExport = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/exports`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send();
    expect(adminExport.status).toBe(403);

    const outsiderExport = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/exports`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send();
    expect(outsiderExport.status).toBe(404);
  });

  it('blocks representative writes when workspace is archived and allows unarchive by owner', async () => {
    const owner = await register('wl-archive@example.com');
    const ws = await createWorkspace(owner.accessToken, 'Archive WS', 'archive-ws');

    const archive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ confirm: true });
    expect(archive.status).toBe(200);
    expect(archive.body.data.lifecycle.status).toBe('ARCHIVED');

    const createProject = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Blocked', key: 'BLK' });
    expect(createProject.status).toBe(409);
    expect(createProject.body.error.code).toBe('WORKSPACE_ARCHIVED');

    const unarchive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/unarchive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ confirm: true });
    expect(unarchive.status).toBe(200);
    expect(unarchive.body.data.lifecycle.status).toBe('ACTIVE');

    const createProjectAfter = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Allowed', key: 'ALW' });
    expect(createProjectAfter.status).toBe(201);
  });

  it('requires owner confirmation fields for deletion request/cancel', async () => {
    const owner = await register('wl-delete@example.com');
    const admin = await register('wl-delete-admin@example.com');
    const ws = await createWorkspace(owner.accessToken, 'Delete WS', 'delete-ws');
    await addMember(ws.id, admin.user.id, 'ADMIN');

    const badConfirm = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/deletion/request`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ currentPassword: PASSWORD, workspaceSlug: 'delete-ws', confirm: false });
    expect(badConfirm.status).toBe(400);

    const wrongSlug = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/deletion/request`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ currentPassword: PASSWORD, workspaceSlug: 'not-it', confirm: true });
    expect(wrongSlug.status).toBe(400);

    const adminDenied = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/deletion/request`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ currentPassword: PASSWORD, workspaceSlug: 'delete-ws', confirm: true });
    expect(adminDenied.status).toBe(403);

    const requested = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/deletion/request`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ currentPassword: PASSWORD, workspaceSlug: 'delete-ws', confirm: true });
    expect(requested.status).toBe(200);
    expect(requested.body.data.lifecycle.status).toBe('DELETION_PENDING');
    expect(requested.body.data.lifecycle.deletionScheduledFor).toBeTruthy();

    const cancel = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/deletion/cancel`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send({ currentPassword: PASSWORD, workspaceSlug: 'delete-ws', confirm: true });
    expect(cancel.status).toBe(200);
    // Deletion request archives the workspace; cancel keeps archived state (safe default).
    expect(cancel.body.data.lifecycle.status).toBe('ARCHIVED');
    expect(cancel.body.data.lifecycle.deletionRequestedAt).toBeNull();
  });

  it('scopes export download tokens to owner/workspace/export and serves ready exports', async () => {
    const owner = await register('wl-export-owner@example.com');
    const otherOwner = await register('wl-export-other@example.com');
    const ws = await createWorkspace(owner.accessToken, 'Export WS', 'export-ws');
    const otherWs = await createWorkspace(otherOwner.accessToken, 'Other WS', 'other-export-ws');

    const requested = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/exports`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Origin', 'http://localhost:5173')
      .send();
    expect(requested.status).toBe(202);
    expect(requested.body.data.export).toMatchObject({
      workspaceId: ws.id,
      status: 'PENDING',
      format: 'JSON',
    });

    const list = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/exports`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);

    const exportId = requested.body.data.export.id as string;
    const objectKey = buildExportObjectKey(ws.id, exportId);
    const root = path.resolve(process.cwd(), env.STORAGE_LOCAL_ROOT);
    const fullPath = path.join(root, ...objectKey.split('/'));
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, JSON.stringify({ ok: true, workspaceId: ws.id }), 'utf8');
    createdFiles.push(fullPath);

    await prisma.workspaceExport.update({
      where: { id: exportId },
      data: {
        status: 'READY',
        objectKey,
        fileName: `workspace-${ws.slug}-export.json`,
        contentType: 'application/json; charset=utf-8',
        sizeBytes: Buffer.byteLength('{"ok":true}'),
        startedAt: new Date(),
        completedAt: new Date(),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const downloadLink = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/exports/${exportId}/download`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(downloadLink.status).toBe(200);
    const downloadUrlPath = downloadLink.body.data.downloadUrlPath as string;
    expect(downloadUrlPath).toContain(
      `/api/v1/workspaces/${ws.id}/exports/${exportId}/download?token=`,
    );

    const forbiddenOtherWorkspace = await request(app)
      .get(`/api/v1/workspaces/${otherWs.id}/exports/${exportId}/download`)
      .query({ token: downloadUrlPath.split('token=')[1] });
    expect([403, 404]).toContain(forbiddenOtherWorkspace.status);

    const badToken = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/exports/${exportId}/download`)
      .query({ token: 'not-a-valid-token' });
    expect([403, 400]).toContain(badToken.status);

    const download = await request(app).get(downloadUrlPath);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/json');
    expect(download.headers['content-disposition']).toContain('attachment;');
    expect(download.text).toContain('"workspaceId"');

    // Revoked owner access should prevent token use (owner removed from workspace).
    await prisma.workspaceMembership.deleteMany({
      where: { workspaceId: ws.id, userId: owner.user.id },
    });
    const revoked = await request(app).get(downloadUrlPath);
    expect([403, 404]).toContain(revoked.status);
  });
});
