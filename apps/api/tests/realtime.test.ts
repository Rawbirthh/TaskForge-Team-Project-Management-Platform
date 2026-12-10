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

async function login(email: string) {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD });
  expect(response.status).toBe(200);
  const cookie = response.headers['set-cookie']?.[0];
  return {
    accessToken: response.body.data.accessToken as string,
    user: response.body.data.user as { id: string; email: string },
    cookie,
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

async function createProject(accessToken: string, workspaceId: string, name = 'Project') {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name, key: 'PRJ', visibility: 'PRIVATE' });
  expect(response.status).toBe(201);
  return response.body.data.project as { id: string; workspaceId: string };
}

function connectClient(token?: string, queryToken?: string): ClientSocket {
  const options: {
    transports: ['websocket'];
    auth: Record<string, string>;
    autoConnect: true;
    reconnection: false;
    timeout: number;
    query?: Record<string, string>;
  } = {
    transports: ['websocket'],
    auth: token ? { token } : {},
    autoConnect: true,
    reconnection: false,
    timeout: 3000,
  };
  if (queryToken) {
    options.query = { token: queryToken };
  }
  return ioClient(baseUrl, options);
}

function waitForConnect(socket: ClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (err) => reject(err));
  });
}

function waitForConnectError(socket: ClientSocket): Promise<Error> {
  return new Promise((resolve, reject) => {
    socket.once('connect_error', (err) => resolve(err));
    socket.once('connect', () => reject(new Error('Expected connect_error')));
  });
}

function emitWithAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (response: Ack<T>) => resolve(response));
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

describe('Feature 25 realtime foundation', () => {
  it('authenticates a valid socket and joins personal room; rejects missing/invalid/query token', async () => {
    const owner = await register('owner-rt@example.com');

    const okSocket = connectClient(owner.accessToken);
    await waitForConnect(okSocket);
    expect(okSocket.connected).toBe(true);
    okSocket.disconnect();

    const missing = connectClient();
    const missingErr = await waitForConnectError(missing);
    expect(missingErr.message).toContain('UNAUTHENTICATED');
    missing.disconnect();

    const invalid = connectClient('not-a-jwt');
    const invalidErr = await waitForConnectError(invalid);
    expect(invalidErr.message).toContain('UNAUTHENTICATED');
    invalid.disconnect();

    const queryOnly = connectClient(undefined, owner.accessToken);
    const queryErr = await waitForConnectError(queryOnly);
    expect(queryErr.message).toContain('UNAUTHENTICATED');
    queryOnly.disconnect();
  });

  it('rejects revoked-session token for connect', async () => {
    const owner = await register('revoked-rt@example.com');
    const loginRes = await login('revoked-rt@example.com');

    // Revoke all sessions via logout using refresh cookie flow by logging out specific session through API.
    // Easiest: call logout endpoint which revokes current session; need cookie + csrf.
    // Instead, revoke directly in DB for determinism (state setup), then assert socket auth rejects.
    await prisma.session.updateMany({
      where: { userId: owner.user.id },
      data: { revokedAt: new Date() },
    });

    const socket = connectClient(loginRes.accessToken);
    const err = await waitForConnectError(socket);
    expect(err.message).toContain('UNAUTHENTICATED');
    socket.disconnect();
  });

  it('enforces workspace/project room authorization and payload validation', async () => {
    const owner = await register('owner-room@example.com');
    const outsider = await register('outsider-room@example.com');
    const workspace = await createWorkspace(owner.accessToken, 'Realtime WS');
    const project = await createProject(owner.accessToken, workspace.id, 'Secret Project');

    const socket = connectClient(owner.accessToken);
    await waitForConnect(socket);

    const joinWs = await emitWithAck<{ workspaceId: string }>(socket, 'realtime:join-workspace', {
      v: 1,
      workspaceId: workspace.id,
    });
    expect(joinWs).toEqual({ ok: true, data: { workspaceId: workspace.id } });

    const joinProject = await emitWithAck<{ workspaceId: string; projectId: string }>(
      socket,
      'realtime:join-project',
      { v: 1, workspaceId: workspace.id, projectId: project.id },
    );
    expect(joinProject).toEqual({
      ok: true,
      data: { workspaceId: workspace.id, projectId: project.id },
    });

    const badPayload = await emitWithAck(socket, 'realtime:join-workspace', {
      workspaceId: 'nope',
    });
    expect(badPayload.ok).toBe(false);
    if (!badPayload.ok) expect(badPayload.error.code).toBe('VALIDATION_ERROR');

    socket.disconnect();

    const outsiderSocket = connectClient(outsider.accessToken);
    await waitForConnect(outsiderSocket);

    const deniedWs = await emitWithAck(outsiderSocket, 'realtime:join-workspace', {
      v: 1,
      workspaceId: workspace.id,
    });
    expect(deniedWs.ok).toBe(false);
    if (!deniedWs.ok) expect(deniedWs.error.code).toBe('WORKSPACE_NOT_FOUND');

    const deniedProject = await emitWithAck(outsiderSocket, 'realtime:join-project', {
      v: 1,
      workspaceId: workspace.id,
      projectId: project.id,
    });
    expect(deniedProject.ok).toBe(false);
    if (!deniedProject.ok) {
      // Opaque deny: resolveProjectAccess checks workspace membership first.
      expect(['WORKSPACE_NOT_FOUND', 'PROJECT_NOT_FOUND']).toContain(deniedProject.error.code);
    }

    outsiderSocket.disconnect();
  });

  it('evicts sockets when workspace membership is removed', async () => {
    const owner = await register('owner-evict@example.com');
    const member = await register('member-evict@example.com');
    const workspace = await createWorkspace(owner.accessToken, 'Evict WS');

    // invite/add member by creating membership directly? easier use invite flow; but simpler: create membership via DB with ACTIVE role MEMBER.
    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: member.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });

    const memberSocket = connectClient(member.accessToken);
    await waitForConnect(memberSocket);
    const joined = await emitWithAck<{ workspaceId: string }>(
      memberSocket,
      'realtime:join-workspace',
      {
        v: 1,
        workspaceId: workspace.id,
      },
    );
    expect(joined.ok).toBe(true);

    const revokedEvent = new Promise<{ scope: string; workspaceId?: string }>((resolve) => {
      memberSocket.once(
        'realtime:authorization-revoked',
        (payload: { scope: string; workspaceId?: string }) => resolve(payload),
      );
    });

    // remove membership via API
    const membersRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/members?limit=20`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(membersRes.status).toBe(200);
    const target = (
      membersRes.body.data.items as Array<{ membership: { id: string }; user: { id: string } }>
    ).find((m) => m.user.id === member.user.id);
    expect(target).toBeDefined();

    const removeRes = await request(app)
      .delete(`/api/v1/workspaces/${workspace.id}/members/${target!.membership.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(removeRes.status).toBe(204);

    const payload = await revokedEvent;
    expect(payload.scope).toBe('workspace');
    expect(payload.workspaceId).toBe(workspace.id);

    // rejoin denied
    const rejoin = await emitWithAck(memberSocket, 'realtime:join-workspace', {
      v: 1,
      workspaceId: workspace.id,
    });
    expect(rejoin.ok).toBe(false);

    memberSocket.disconnect();
  });
});
