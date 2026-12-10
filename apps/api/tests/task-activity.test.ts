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

async function register(email: string, displayName = 'User') {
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

async function createProject(accessToken: string, workspaceId: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key: 'ALPHA', name: 'Alpha' });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string };
}

async function statuses(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/workflow-statuses`)
    .set('Authorization', `Bearer ${accessToken}`);
  expect(response.status).toBe(200);
  return response.body.data.items as Array<{ id: string; key: string; name: string }>;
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
  return response.body.data.task as {
    id: string;
    title: string;
    statusId: string;
    updatedAt: string;
    assigneeId: string | null;
  };
}

function listActivity(
  token: string,
  workspaceId: string,
  projectId: string,
  taskId: string,
  q = '',
) {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/activity${q}`)
    .set('Authorization', `Bearer ${token}`);
}

type ActivityItem = {
  eventType: string;
  metadata: Record<string, unknown> | null;
};

describe('Feature 22: task activity history', () => {
  it('requires auth and enforces project access (no cross-workspace leak)', async () => {
    const owner = await register('f22-auth-owner@example.com', 'Owner');
    const outsider = await register('f22-auth-outsider@example.com', 'Outsider');
    const ws = await createWorkspace(owner.accessToken, 'F22 WS');
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id);

    const noAuth = await request(app).get(
      `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/activity`,
    );
    expect(noAuth.status).toBe(401);

    const forbidden = await listActivity(outsider.accessToken, ws.id, project.id, task.id);
    expect([403, 404]).toContain(forbidden.status);

    const otherWs = await createWorkspace(outsider.accessToken, 'Other WS');
    const cross = await listActivity(outsider.accessToken, otherWs.id, project.id, task.id);
    expect([403, 404]).toContain(cross.status);
  });

  it('records task creation and paginates newest-first with safe DTO', async () => {
    const owner = await register('f22-create@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'F22 WS2');
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id, { title: 'Created title' });

    const res = await listActivity(
      owner.accessToken,
      ws.id,
      project.id,
      task.id,
      '?page=1&limit=20',
    );
    expect(res.status).toBe(200);
    expect(res.body.data.page).toBe(1);
    expect(res.body.data.limit).toBe(20);
    expect(res.body.data.total).toBe(1);
    expect(res.body.data.items[0]).toMatchObject({
      taskId: task.id,
      eventType: 'TASK_CREATED',
      actor: { id: owner.user.id, displayName: 'Owner' },
    });
    expect(res.body.data.items[0].metadata).toMatchObject({ title: 'Created title' });
    expect(typeof res.body.data.items[0].createdAt).toBe('string');
    // no sensitive fields
    expect(res.body.data.items[0]).not.toHaveProperty('objectKey');
  });

  it('records field changes, status/label/assignee changes, and no event for no-op/stale move', async () => {
    const owner = await register('f22-update-owner@example.com', 'Owner');
    const member = await register('f22-update-member@example.com', 'Member');
    const ws = await createWorkspace(owner.accessToken, 'F22 WS3');
    const project = await createProject(owner.accessToken, ws.id);
    // Add member to workspace/project for assignee eligibility
    const invite = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/invitations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'f22-update-member@example.com', role: 'MEMBER' });
    expect(invite.status).toBe(201);
    // accept invite
    const accept = await request(app)
      .post(`/api/v1/workspaces/invitations/${invite.body.data.invitation.token}/accept`)
      .set('Authorization', `Bearer ${member.accessToken}`);
    // some flows differ; if accept route differs, fallback to direct membership
    if (accept.status !== 200 && accept.status !== 201) {
      await prisma.workspaceMembership.create({
        data: { workspaceId: ws.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
      });
    }
    // Ensure project membership for contributor access
    await prisma.projectMembership.upsert({
      where: { projectId_userId: { projectId: project.id, userId: member.user.id } },
      update: { role: 'CONTRIBUTOR', status: 'ACTIVE' },
      create: {
        projectId: project.id,
        userId: member.user.id,
        role: 'CONTRIBUTOR',
        status: 'ACTIVE',
      },
    });

    const label = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/labels`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Bug', color: '#ff0000' });
    expect(label.status).toBe(201);
    const labelId = label.body.data.label.id as string;

    const wf = await statuses(owner.accessToken, ws.id, project.id);
    const todo = wf.find((s) => s.key === 'TODO')!;
    const done = wf.find((s) => s.key === 'DONE')!;

    const task = await createTask(owner.accessToken, ws.id, project.id, {
      title: 'Original',
      description: 'Hello',
      statusId: todo.id,
      priority: 'MEDIUM',
    });

    const patch = await request(app)
      .patch(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'Renamed',
        description: null,
        statusId: done.id,
        assigneeId: member.user.id,
        priority: 'HIGH',
        startDate: '2026-01-01',
        dueDate: '2026-01-10',
        estimate: 5,
        labelIds: [labelId],
      });
    expect(patch.status).toBe(200);

    const afterPatch = await listActivity(
      owner.accessToken,
      ws.id,
      project.id,
      task.id,
      '?page=1&limit=50',
    );
    expect(afterPatch.status).toBe(200);
    const types = (afterPatch.body.data.items as ActivityItem[]).map((i) => i.eventType);
    expect(types).toContain('TASK_TITLE_CHANGED');
    expect(types).toContain('TASK_DESCRIPTION_CHANGED');
    expect(types).toContain('TASK_STATUS_CHANGED');
    expect(types).toContain('TASK_ASSIGNEE_CHANGED');
    expect(types).toContain('TASK_PRIORITY_CHANGED');
    expect(types).toContain('TASK_START_DATE_CHANGED');
    expect(types).toContain('TASK_DUE_DATE_CHANGED');
    expect(types).toContain('TASK_ESTIMATE_CHANGED');
    expect(types).toContain('TASK_LABELS_CHANGED');

    const desc = (afterPatch.body.data.items as ActivityItem[]).find(
      (i) => i.eventType === 'TASK_DESCRIPTION_CHANGED',
    );
    expect(desc).toBeDefined();
    expect(desc?.metadata).toEqual({ fromHasValue: true, toHasValue: false });
    expect(JSON.stringify(desc?.metadata)).not.toContain('Hello');

    // stale move conflict => no new status activity
    const beforeMoveCount = afterPatch.body.data.total as number;
    const staleMove = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: todo.id, expectedUpdatedAt: task.updatedAt });
    expect(staleMove.status).toBe(409);

    const afterStale = await listActivity(
      owner.accessToken,
      ws.id,
      project.id,
      task.id,
      '?page=1&limit=50',
    );
    expect(afterStale.body.data.total).toBe(beforeMoveCount);
  });

  it('records archive/restore and is idempotent (no duplicate event on repeat)', async () => {
    const owner = await register('f22-archive@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'F22 WS4');
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id);

    const archive = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archive.status).toBe(200);
    const archiveAgain = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveAgain.status).toBe(200);

    const restore = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/restore`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(restore.status).toBe(200);
    const restoreAgain = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/restore`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(restoreAgain.status).toBe(200);

    const res = await listActivity(
      owner.accessToken,
      ws.id,
      project.id,
      task.id,
      '?page=1&limit=50',
    );
    const types = (res.body.data.items as ActivityItem[]).map((i) => i.eventType);
    expect(types.filter((t: string) => t === 'TASK_ARCHIVED')).toHaveLength(1);
    expect(types.filter((t: string) => t === 'TASK_RESTORED')).toHaveLength(1);
  });

  it('records comment creation and attachment confirm/delete with safe metadata', async () => {
    const owner = await register('f22-collab@example.com', 'Owner');
    const ws = await createWorkspace(owner.accessToken, 'F22 WS5');
    const project = await createProject(owner.accessToken, ws.id);
    const task = await createTask(owner.accessToken, ws.id, project.id);

    const comment = await request(app)
      .post(`/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'secret-ish body should not be copied', mentionUserIds: [] });
    expect(comment.status).toBe(201);
    const commentId = comment.body.data.comment.id as string;

    // Create attachment row directly (bypass storage upload) then confirm via signed content flow is complex;
    // instead init upload to get pending row, write bytes via local upload endpoint, then confirm.
    const init = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/init-upload`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ fileName: 'proof.txt', contentType: 'text/plain', sizeBytes: 5 });
    expect(init.status).toBe(201);
    const attachmentId = init.body.data.attachment.id as string;
    const uploadUrl = init.body.data.upload.url as string;

    // upload raw bytes to local upload endpoint
    const token = new URL(uploadUrl, 'http://localhost').searchParams.get('token');
    expect(token).toBeTruthy();
    const upload = await request(app)
      .put(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/${attachmentId}/upload-content?token=${encodeURIComponent(token!)}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('hello'));
    expect([200, 201, 204]).toContain(upload.status);

    const confirm = await request(app)
      .post(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/${attachmentId}/confirm`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(confirm.status).toBe(200);

    const del = await request(app)
      .delete(
        `/api/v1/workspaces/${ws.id}/projects/${project.id}/tasks/${task.id}/attachments/${attachmentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(del.status).toBe(200);

    const res = await listActivity(
      owner.accessToken,
      ws.id,
      project.id,
      task.id,
      '?page=1&limit=50',
    );
    expect(res.status).toBe(200);
    const items = res.body.data.items as ActivityItem[];
    const commentEvent = items.find((i) => i.eventType === 'TASK_COMMENT_CREATED');
    expect(commentEvent).toBeDefined();
    expect(commentEvent?.metadata).toEqual({ commentId });
    expect(JSON.stringify(commentEvent?.metadata)).not.toContain('secret-ish');

    const added = items.find((i) => i.eventType === 'TASK_ATTACHMENT_ADDED');
    expect(added).toBeDefined();
    expect(added?.metadata).toMatchObject({
      attachmentId,
      fileName: 'proof.txt',
      contentType: 'text/plain',
      sizeBytes: 5,
    });
    expect(JSON.stringify(added?.metadata)).not.toContain('objectKey');
    expect(JSON.stringify(added?.metadata)).not.toContain('url');
    expect(JSON.stringify(added?.metadata)).not.toContain('token');

    const removed = items.find((i) => i.eventType === 'TASK_ATTACHMENT_REMOVED');
    expect(removed).toBeDefined();
    expect(removed?.metadata).toMatchObject({ attachmentId, fileName: 'proof.txt' });
  });
});
