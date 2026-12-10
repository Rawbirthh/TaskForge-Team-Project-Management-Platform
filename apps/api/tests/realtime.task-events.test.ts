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

async function register(email: string) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName: 'Realtime User' });
  expect(response.status).toBe(201);
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; email: string },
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

interface TaskChangedEventPayload {
  v: 1;
  kind: 'TASK_CREATED' | 'TASK_UPDATED' | 'TASK_MOVED' | 'TASK_ARCHIVED' | 'TASK_RESTORED';
  workspaceId: string;
  projectId: string;
  taskId: string;
  actorUserId: string;
  occurredAt: string;
  task: {
    id: string;
    projectId: string;
    workspaceId: string;
    statusId: string;
    assigneeId: string | null;
    priority: string;
    dueDate: string | null;
    startDate: string | null;
    updatedAt: string;
    archivedAt: string | null;
    boardPosition: number;
    parentTaskId: string | null;
  };
  changedFields?: string[];
}

function waitForTaskChanged(
  socket: ClientSocket,
  predicate: (payload: TaskChangedEventPayload) => boolean,
  timeoutMs = 2000,
): Promise<TaskChangedEventPayload> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('task:changed', handler);
      reject(new Error('Timed out waiting for task:changed'));
    }, timeoutMs);
    const handler = (payload: TaskChangedEventPayload) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off('task:changed', handler);
      resolve(payload);
    };
    socket.on('task:changed', handler);
  });
}

function expectNoTaskChanged(socket: ClientSocket, timeoutMs = 300): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('task:changed', handler);
      resolve();
    }, timeoutMs);
    const handler = (payload: TaskChangedEventPayload) => {
      clearTimeout(timer);
      socket.off('task:changed', handler);
      reject(new Error(`Unexpected task:changed: ${JSON.stringify(payload)}`));
    };
    socket.on('task:changed', handler);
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

describe('Feature 26 task realtime events', () => {
  it('publishes task create/update/move/archive/restore to authorized project room members only', async () => {
    const owner = await register('owner-f26@example.com');
    const member = await register('member-f26@example.com');
    const outsider = await register('outsider-f26@example.com');

    const workspace = await createWorkspace(owner.accessToken, 'F26 WS');
    const project = await createProject(owner.accessToken, workspace.id, 'F26 Project', 'PRJ');
    const otherProject = await createProject(
      owner.accessToken,
      workspace.id,
      'Other Project',
      'OTH',
    );

    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    // give member project access (private project requires explicit access; create project made owner manager implicitly)
    await prisma.projectMembership.create({
      data: { projectId: project.id, userId: member.user.id, role: 'CONTRIBUTOR' },
    });

    const ownerSocket = connectClient(owner.accessToken);
    const memberSocket = connectClient(member.accessToken);
    const outsiderSocket = connectClient(outsider.accessToken);
    await Promise.all([
      waitForConnect(ownerSocket),
      waitForConnect(memberSocket),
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
    // outsider cannot join (no workspace membership)
    const outsiderJoin = await emitWithAck(outsiderSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(outsiderJoin.ok).toBe(false);

    // outsider joins a different authorized project? no access; instead connect a socket that is connected but not joined
    const unjoinedSocket = connectClient(owner.accessToken);
    await waitForConnect(unjoinedSocket);

    // CREATE
    const createPromise = waitForTaskChanged(memberSocket, (p) => p.kind === 'TASK_CREATED');
    const noCreateForUnjoined = expectNoTaskChanged(unjoinedSocket);
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Realtime task', priority: 'HIGH' });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.task.id as string;
    const createdEvent = await createPromise;
    await noCreateForUnjoined;
    expect(createdEvent).toMatchObject({
      v: 1,
      kind: 'TASK_CREATED',
      workspaceId: workspace.id,
      projectId: project.id,
      taskId,
      actorUserId: owner.user.id,
    });
    expect(createdEvent.task).toMatchObject({
      id: taskId,
      statusId: expect.any(String),
      priority: 'HIGH',
    });
    expect(createdEvent.task).not.toHaveProperty('title');
    expect(createdEvent.task).not.toHaveProperty('description');

    // UPDATE
    const updatePromise = waitForTaskChanged(memberSocket, (p) => p.kind === 'TASK_UPDATED');
    const updateRes = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Realtime task renamed', priority: 'URGENT', assigneeId: member.user.id });
    expect(updateRes.status).toBe(200);
    const updatedEvent = await updatePromise;
    expect(updatedEvent.task.priority).toBe('URGENT');
    expect(updatedEvent.task.assigneeId).toBe(member.user.id);
    expect(updatedEvent.actorUserId).toBe(owner.user.id);

    // MOVE
    const statusesRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(statusesRes.status).toBe(200);
    const statuses = (statusesRes.body.data.items ??
      statusesRes.body.data.statuses ??
      statusesRes.body.data) as Array<{
      id: string;
      category: string;
      isActive: boolean;
    }>;
    const inProgress = statuses.find((s) => s.category === 'IN_PROGRESS' && s.isActive);
    expect(inProgress).toBeDefined();

    const taskBeforeMove = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(taskBeforeMove.status).toBe(200);
    const expectedUpdatedAt = taskBeforeMove.body.data.task.updatedAt as string;

    const movePromise = waitForTaskChanged(memberSocket, (p) => p.kind === 'TASK_MOVED');
    const moveRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: inProgress!.id, expectedUpdatedAt });
    expect(moveRes.status).toBe(200);
    const movedEvent = await movePromise;
    expect(movedEvent.task.statusId).toBe(inProgress!.id);

    // ARCHIVE
    const archivePromise = waitForTaskChanged(memberSocket, (p) => p.kind === 'TASK_ARCHIVED');
    const archiveRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(archiveRes.status).toBe(200);
    const archivedEvent = await archivePromise;
    expect(archivedEvent.task.archivedAt).toEqual(expect.any(String));

    // RESTORE
    const restorePromise = waitForTaskChanged(memberSocket, (p) => p.kind === 'TASK_RESTORED');
    const restoreRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/restore`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(restoreRes.status).toBe(200);
    const restoredEvent = await restorePromise;
    expect(restoredEvent.task.archivedAt).toBeNull();

    // no event for failed/conflicting move
    const staleMove = expectNoTaskChanged(memberSocket);
    const conflictRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/move`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ statusId: inProgress!.id, expectedUpdatedAt: '2000-01-01T00:00:00.000Z' });
    expect(conflictRes.status).toBe(409);
    await staleMove;

    // cross-project isolation: event in other project not received by project room listeners
    const otherTaskRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${otherProject.id}/tasks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Other project task' });
    expect(otherTaskRes.status).toBe(201);
    await expectNoTaskChanged(memberSocket);

    ownerSocket.disconnect();
    memberSocket.disconnect();
    outsiderSocket.disconnect();
    unjoinedSocket.disconnect();
  });
});
