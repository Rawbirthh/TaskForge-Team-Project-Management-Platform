import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

let tmpDir = '';

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'taskforge-attachments-'));
  process.env.STORAGE_LOCAL_ROOT = tmpDir;
});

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
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

async function register(email: string, displayName = 'User') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(res.status).toBe(201);
  return {
    accessToken: res.body.data.accessToken as string,
    user: res.body.data.user as { id: string },
  };
}

async function createWorkspace(accessToken: string, name = 'WS') {
  const res = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(res.status).toBe(201);
  return res.body.data.workspace as { id: string };
}

async function createProject(accessToken: string, workspaceId: string) {
  const res = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key: 'ALPHA', name: 'Alpha' });
  expect(res.status).toBe(201);
  return res.body.data.project as { id: string };
}

async function createTask(accessToken: string, workspaceId: string, projectId: string) {
  const res = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Task with files' });
  expect(res.status).toBe(201);
  return res.body.data.task as { id: string };
}

describe('task attachments (Feature 21)', () => {
  it('uploads, confirms, lists, downloads, and deletes an attachment', async () => {
    const owner = await register('owner-attach@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id);

    const initRes = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/init-upload`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ fileName: 'hello.txt', contentType: 'text/plain', sizeBytes: 5 });
    expect(initRes.status).toBe(201);
    expect(initRes.body.data.upload.url).toContain('/upload-content?token=');
    const attachmentId = initRes.body.data.attachment.id as string;

    const uploadRes = await request(app)
      .put(initRes.body.data.upload.url)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('hello'));
    expect(uploadRes.status).toBe(204);

    const confirmRes = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/${attachmentId}/confirm`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({});
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.attachment.status).toBe('ACTIVE');

    const listRes = await request(app)
      .get(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].fileName).toBe('hello.txt');

    const dlRes = await request(app)
      .get(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/${attachmentId}/download`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.body.data.download.url).toContain('/content?token=');

    const contentRes = await request(app)
      .get(dlRes.body.data.download.url)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(contentRes.status).toBe(200);
    expect(contentRes.text).toBe('hello');

    const delRes = await request(app)
      .delete(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/${attachmentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(delRes.status).toBe(200);
  });

  it('rejects invalid type and unauthorized access', async () => {
    const owner = await register('owner2@example.com', 'Owner');
    const other = await register('other2@example.com', 'Other');
    const ws = await createWorkspace(owner.accessToken);
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id);

    const badType = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/init-upload`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ fileName: 'evil.exe', contentType: 'application/x-msdownload', sizeBytes: 123 });
    expect(badType.status).toBe(400);

    const noAccess = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/init-upload`,
      )
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ fileName: 'hello.txt', contentType: 'text/plain', sizeBytes: 5 });
    expect([403, 404]).toContain(noAccess.status);
  });
});
