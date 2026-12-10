import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { closeRealtimeServer, createRealtimeServer } from '../src/realtime/index.js';

const app = createApp();
const PASSWORD = 'password123456';

let httpServer: HttpServer;
let baseUrl: string;

type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

interface CommentChangedEvent {
  v: 1;
  action: 'created' | 'updated' | 'deleted';
  workspaceId: string;
  projectId: string;
  taskId: string;
  commentId: string;
  actorUserId: string;
  occurredAt: string;
}

interface PresenceEvent {
  v: 1;
  workspaceId: string;
  projectId: string;
  viewers: { userId: string; displayName: string }[];
  viewerCount: number;
  occurredAt: string;
}

async function cleanup(): Promise<void> {
  await prisma.taskAttachment.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectLabel.deleteMany();
  await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
  await prisma.task.deleteMany();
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

async function register(email: string, displayName: string) {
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
  name = 'Project',
  key = 'PRJ',
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name, key, visibility: 'PRIVATE' });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; workspaceId: string };
}

async function createTask(accessToken: string, workspaceId: string, projectId: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/tasks`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Realtime comment task' });
  expect(response.status).toBe(201);
  return response.body.data.task as { id: string };
}

async function addProjectMember(
  ownerToken: string,
  workspaceId: string,
  projectId: string,
  userId: string,
  role = 'CONTRIBUTOR',
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/members`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ userId, role });
  expect(response.status).toBe(201);
}

function connectClient(token: string): ClientSocket {
  return ioClient(baseUrl, {
    transports: ['websocket'],
    auth: { token },
    autoConnect: true,
    reconnection: false,
    timeout: 3000,
  });
}

function waitForConnect(socket: ClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (err) => reject(err));
  });
}

function emitWithAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (response: Ack<T>) => resolve(response));
  });
}

function waitForEvent<T>(
  socket: ClientSocket,
  event: string,
  predicate: (payload: T) => boolean,
  timeoutMs = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

function expectNoEvent(socket: ClientSocket, event: string, timeoutMs = 350): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, timeoutMs);
    const handler = (payload: unknown) => {
      clearTimeout(timer);
      socket.off(event, handler);
      reject(new Error(`Unexpected ${event}: ${JSON.stringify(payload)}`));
    };
    socket.on(event, handler);
  });
}

beforeAll(async () => {
  await cleanup();
  httpServer = createServer(app);
  createRealtimeServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const port = (httpServer.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await cleanup();
});

afterAll(async () => {
  await closeRealtimeServer();
  if (httpServer.listening) {
    await new Promise<void>((resolve, reject) =>
      httpServer.close((err) => (err ? reject(err) : resolve())),
    );
  }
  await prisma.$disconnect();
});

describe('Feature 27 realtime comments', () => {
  it('broadcasts create/update/delete to the authorized project room only', async () => {
    const owner = await register('owner-f27@example.com', 'Owner Realtime');
    const member = await register('member-f27@example.com', 'Member Realtime');
    const outsider = await register('outsider-f27@example.com', 'Outsider Realtime');

    const workspace = await createWorkspace(owner.accessToken, 'F27 Comments WS');
    const project = await createProject(owner.accessToken, workspace.id, 'F27 Project', 'F27');
    const otherProject = await createProject(
      owner.accessToken,
      workspace.id,
      'Other Project',
      'OTH',
    );

    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await addProjectMember(owner.accessToken, workspace.id, project.id, member.user.id);
    const task = await createTask(owner.accessToken, workspace.id, project.id);

    const ownerSocket = connectClient(owner.accessToken);
    const memberSocket = connectClient(member.accessToken);
    const otherProjectSocket = connectClient(owner.accessToken);
    const outsiderSocket = connectClient(outsider.accessToken);
    await Promise.all([
      waitForConnect(ownerSocket),
      waitForConnect(memberSocket),
      waitForConnect(otherProjectSocket),
      waitForConnect(outsiderSocket),
    ]);

    const ownerJoin = await emitWithAck(ownerSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(ownerJoin.ok).toBe(true);
    const memberJoin = await emitWithAck(memberSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(memberJoin.ok).toBe(true);
    const otherProjectJoin = await emitWithAck(otherProjectSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: otherProject.id,
    });
    expect(otherProjectJoin.ok).toBe(true);

    const outsiderJoin = await emitWithAck(outsiderSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(outsiderJoin.ok).toBe(false);

    // CREATE
    const ownerCreatePromise = waitForEvent<CommentChangedEvent>(
      ownerSocket,
      'comment:changed',
      (payload) => payload.action === 'created' && payload.taskId === task.id,
    );
    const memberCreatePromise = waitForEvent<CommentChangedEvent>(
      memberSocket,
      'comment:changed',
      (payload) => payload.action === 'created' && payload.taskId === task.id,
    );
    const noCreateForOtherProject = expectNoEvent(otherProjectSocket, 'comment:changed');

    const createRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'First realtime comment', mentionUserIds: [] });
    expect(createRes.status).toBe(201);
    const commentId = createRes.body.data.comment.id as string;

    const [ownerCreated, memberCreated] = await Promise.all([
      ownerCreatePromise,
      memberCreatePromise,
    ]);
    await noCreateForOtherProject;

    expect(ownerCreated).toMatchObject({
      v: 1,
      action: 'created',
      workspaceId: workspace.id,
      projectId: project.id,
      taskId: task.id,
      commentId,
      actorUserId: owner.user.id,
    });
    expect(ownerCreated.occurredAt).toBe(createRes.body.data.comment.createdAt);
    expect(memberCreated).toMatchObject({ action: 'created', commentId });
    expect(ownerCreated).not.toHaveProperty('body');
    expect(ownerCreated).not.toHaveProperty('mentions');
    expect(ownerCreated).not.toHaveProperty('reactions');

    // Failed create emits nothing.
    const noInvalidCreate = expectNoEvent(memberSocket, 'comment:changed');
    const invalidCreateRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: '   ', mentionUserIds: [] });
    expect(invalidCreateRes.status).toBe(400);
    await noInvalidCreate;

    // UPDATE
    const ownerUpdatePromise = waitForEvent<CommentChangedEvent>(
      ownerSocket,
      'comment:changed',
      (payload) => payload.action === 'updated' && payload.commentId === commentId,
    );
    const memberUpdatePromise = waitForEvent<CommentChangedEvent>(
      memberSocket,
      'comment:changed',
      (payload) => payload.action === 'updated' && payload.commentId === commentId,
    );
    const updateRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'Edited realtime comment' });
    expect(updateRes.status).toBe(200);

    const [ownerUpdated, memberUpdated] = await Promise.all([
      ownerUpdatePromise,
      memberUpdatePromise,
    ]);
    expect(ownerUpdated).toMatchObject({
      action: 'updated',
      commentId,
      actorUserId: owner.user.id,
    });
    expect(ownerUpdated.occurredAt).toBe(updateRes.body.data.comment.editedAt);
    expect(ownerUpdated).not.toHaveProperty('body');
    expect(memberUpdated).toMatchObject({ action: 'updated', commentId });

    const listAfterUpdate = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments?page=1&limit=20`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(listAfterUpdate.status).toBe(200);
    expect(listAfterUpdate.body.data.items[0].body).toBe('Edited realtime comment');
    expect(listAfterUpdate.body.data.items[0].editedAt).toEqual(expect.any(String));

    // Non-author edit is denied and emits nothing.
    const noDeniedUpdate = expectNoEvent(ownerSocket, 'comment:changed');
    const deniedUpdate = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ body: 'Member edit' });
    expect(deniedUpdate.status).toBe(403);
    await noDeniedUpdate;

    // Reconnect: persisted history is available through REST.
    memberSocket.disconnect();
    const memberReconnect = connectClient(member.accessToken);
    await waitForConnect(memberReconnect);
    const rejoin = await emitWithAck(memberReconnect, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(rejoin.ok).toBe(true);
    const listAfterReconnect = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments?page=1&limit=20`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(listAfterReconnect.status).toBe(200);
    expect(listAfterReconnect.body.data.items[0].body).toBe('Edited realtime comment');

    // DELETE
    const ownerDeletePromise = waitForEvent<CommentChangedEvent>(
      ownerSocket,
      'comment:changed',
      (payload) => payload.action === 'deleted' && payload.commentId === commentId,
    );
    const memberDeletePromise = waitForEvent<CommentChangedEvent>(
      memberReconnect,
      'comment:changed',
      (payload) => payload.action === 'deleted' && payload.commentId === commentId,
    );
    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(deleteRes.status).toBe(200);

    const [ownerDeleted, memberDeleted] = await Promise.all([
      ownerDeletePromise,
      memberDeletePromise,
    ]);
    expect(ownerDeleted).toMatchObject({
      action: 'deleted',
      commentId,
      actorUserId: owner.user.id,
    });
    expect(ownerDeleted.occurredAt).toBe(deleteRes.body.data.comment.deletedAt);
    expect(ownerDeleted).not.toHaveProperty('body');
    expect(memberDeleted).toMatchObject({ action: 'deleted', commentId });

    const listAfterDelete = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments?page=1&limit=20`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(listAfterDelete.status).toBe(200);
    expect(listAfterDelete.body.data.total).toBe(1);
    expect(listAfterDelete.body.data.items[0]).toMatchObject({
      id: commentId,
      body: null,
      isDeleted: true,
    });

    // Deleting an already-deleted comment emits nothing.
    const noRepeatedDelete = expectNoEvent(ownerSocket, 'comment:changed');
    const repeatedDelete = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(repeatedDelete.status).toBe(409);
    await noRepeatedDelete;

    ownerSocket.disconnect();
    memberReconnect.disconnect();
    otherProjectSocket.disconnect();
    outsiderSocket.disconnect();
  }, 20_000);
});

describe('Feature 27 realtime presence', () => {
  it('publishes authorized, deduplicated presence and cleans up on disconnect and revocation', async () => {
    const owner = await register('presence-owner@example.com', 'Ada Presence');
    const member = await register('presence-member@example.com', 'Grace Presence');

    const workspace = await createWorkspace(owner.accessToken, 'F27 Presence WS');
    const project = await createProject(owner.accessToken, workspace.id, 'F27 Presence', 'PRZ');
    const otherProject = await createProject(
      owner.accessToken,
      workspace.id,
      'Other Presence',
      'OPZ',
    );

    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    await addProjectMember(owner.accessToken, workspace.id, project.id, member.user.id);

    const ownerSocket = connectClient(owner.accessToken);
    const memberSocket = connectClient(member.accessToken);
    const otherProjectSocket = connectClient(owner.accessToken);
    await Promise.all([
      waitForConnect(ownerSocket),
      waitForConnect(memberSocket),
      waitForConnect(otherProjectSocket),
    ]);

    const ownerJoinPromise = waitForEvent<PresenceEvent>(
      ownerSocket,
      'presence:updated',
      (payload) => payload.projectId === project.id && payload.viewerCount === 1,
    );
    const ownerJoin = await emitWithAck(ownerSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(ownerJoin.ok).toBe(true);
    const ownerSnapshot = await ownerJoinPromise;
    expect(ownerSnapshot.viewers).toEqual([
      { userId: owner.user.id, displayName: owner.user.displayName },
    ]);

    const otherJoin = await emitWithAck(otherProjectSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: otherProject.id,
    });
    expect(otherJoin.ok).toBe(true);

    const ownerMemberJoinPromise = waitForEvent<PresenceEvent>(
      ownerSocket,
      'presence:updated',
      (payload) => payload.projectId === project.id && payload.viewerCount === 2,
    );
    const memberJoinPromise = waitForEvent<PresenceEvent>(
      memberSocket,
      'presence:updated',
      (payload) => payload.projectId === project.id && payload.viewerCount === 2,
    );

    const memberJoin = await emitWithAck(memberSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(memberJoin.ok).toBe(true);

    const [ownerTwoViewers, memberTwoViewers] = await Promise.all([
      ownerMemberJoinPromise,
      memberJoinPromise,
    ]);
    expect(ownerTwoViewers.viewers).toEqual([
      { userId: owner.user.id, displayName: owner.user.displayName },
      { userId: member.user.id, displayName: member.user.displayName },
    ]);
    expect(memberTwoViewers.viewerCount).toBe(2);
    expect(ownerTwoViewers).not.toHaveProperty('email');
    expect(ownerTwoViewers.viewers[0]).not.toHaveProperty('email');
    // Another project room sees no presence for this project.
    await expectNoEvent(otherProjectSocket, 'presence:updated');

    // A second socket for the same user does not duplicate the viewer.
    const ownerSecondSocket = connectClient(owner.accessToken);
    await waitForConnect(ownerSecondSocket);
    const dedupePromise = waitForEvent<PresenceEvent>(
      memberSocket,
      'presence:updated',
      (payload) =>
        payload.projectId === project.id &&
        payload.viewerCount === 2 &&
        payload.viewers.filter((viewer) => viewer.userId === owner.user.id).length === 1,
    );
    const ownerSecondJoin = await emitWithAck(ownerSecondSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(ownerSecondJoin.ok).toBe(true);
    const dedupedSnapshot = await dedupePromise;
    expect(dedupedSnapshot).toMatchObject({ projectId: project.id, viewerCount: 2 });
    expect(dedupedSnapshot.viewers).toHaveLength(2);
    expect(
      dedupedSnapshot.viewers.filter((viewer) => viewer.userId === owner.user.id),
    ).toHaveLength(1);

    // Disconnect cleanup keeps the other socket for the same user.
    const disconnectPromise = waitForEvent<PresenceEvent>(
      ownerSocket,
      'presence:updated',
      (payload) =>
        payload.projectId === project.id &&
        payload.viewerCount === 1 &&
        payload.viewers.length === 1 &&
        payload.viewers[0]?.userId === owner.user.id,
    );
    memberSocket.disconnect();
    const afterDisconnect = await disconnectPromise;
    expect(afterDisconnect.viewers).toEqual([
      { userId: owner.user.id, displayName: owner.user.displayName },
    ]);

    // Rejoin, then remove project access: the revoked socket receives a project
    // revocation and no longer appears in the remaining presence snapshot.
    const memberReconnect = connectClient(member.accessToken);
    await waitForConnect(memberReconnect);
    const rejoinPresencePromise = waitForEvent<PresenceEvent>(
      ownerSocket,
      'presence:updated',
      (payload) => payload.projectId === project.id && payload.viewerCount === 2,
    );
    const rejoin = await emitWithAck(memberReconnect, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(rejoin.ok).toBe(true);
    await rejoinPresencePromise;

    const membersRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/members?page=1&limit=50&status=ACTIVE`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(membersRes.status).toBe(200);
    const memberRow = (membersRes.body.data.items as Array<{ id: string; userId: string }>).find(
      (item) => item.userId === member.user.id,
    );
    expect(memberRow).toBeDefined();

    const revokedPromise = waitForEvent<{ scope: string; projectId?: string }>(
      memberReconnect,
      'realtime:authorization-revoked',
      (payload) => payload.scope === 'project' && payload.projectId === project.id,
    );
    const evictionPresencePromise = waitForEvent<PresenceEvent>(
      ownerSocket,
      'presence:updated',
      (payload) =>
        payload.projectId === project.id &&
        payload.viewerCount === 1 &&
        payload.viewers.length === 1 &&
        payload.viewers[0]?.userId === owner.user.id,
    );

    const removeRes = await request(app)
      .delete(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/members/${memberRow!.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(removeRes.status).toBe(204);

    const revoked = await revokedPromise;
    expect(revoked).toMatchObject({ scope: 'project', projectId: project.id });
    const afterEviction = await evictionPresencePromise;
    expect(afterEviction.viewers).toEqual([
      { userId: owner.user.id, displayName: owner.user.displayName },
    ]);

    const deniedRejoin = await emitWithAck(memberReconnect, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(deniedRejoin.ok).toBe(false);

    ownerSocket.disconnect();
    ownerSecondSocket.disconnect();
    otherProjectSocket.disconnect();
    memberReconnect.disconnect();
  }, 20_000);
});
