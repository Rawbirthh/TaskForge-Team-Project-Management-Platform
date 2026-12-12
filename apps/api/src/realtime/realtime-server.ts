import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { ZodError } from 'zod';
import { corsOrigins, env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { authenticateAccessToken } from '../services/auth.service.js';
import { getActiveMembership } from '../services/membership.service.js';
import { resolveProjectAccess } from '../services/project-access.js';
import { buildProjectPresencePayload } from './realtime-presence.js';
import { RealtimeRegistry, type RealtimeSocket } from './realtime-registry.js';
import { conversationRoom, projectRoom, userRoom, workspaceRoom } from './realtime-rooms.js';
import {
  projectPresencePayloadSchema,
  realtimeConversationRoomSchema,
  realtimeProjectRoomSchema,
  realtimeWorkspaceRoomSchema,
  socketAuthSchema,
} from './realtime.schemas.js';
import type {
  ClientToServerEvents,
  InterServerEvents,
  ProjectPresencePayload,
  RealtimeAck,
  RealtimeSocketData,
  ServerToClientEvents,
} from './realtime.types.js';
import {
  clearRealtimeEvictionHandlers,
  registerRealtimeEvictionHandlers,
} from './realtime-eviction.js';

type RealtimeServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;

let io: RealtimeServer | null = null;
const registry = new RealtimeRegistry();

function emitProjectPresence(workspaceId: string, projectId: string): void {
  const current = io;
  if (!current) return;

  const payload = buildProjectPresencePayload(
    workspaceId,
    projectId,
    registry.getProjectViewers(projectId),
  );
  const parsed = projectPresencePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    logger.error(
      {
        event: 'presence:updated',
        workspaceId,
        projectId,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          code: issue.code,
        })),
      },
      'Skipped realtime presence update: invalid payload',
    );
    return;
  }

  try {
    const data: ProjectPresencePayload = parsed.data;
    current.to(projectRoom(projectId)).emit('presence:updated', data);
  } catch (error) {
    logger.error(
      { err: error, event: 'presence:updated', workspaceId, projectId },
      'Failed to publish realtime presence update',
    );
  }
}

function validationDetails(error: ZodError): unknown {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function ackError(error: unknown): RealtimeAck<never> {
  if (error instanceof ZodError) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid realtime payload',
        details: validationDetails(error),
      },
    };
  }
  if (error instanceof AppError) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
      },
    };
  }
  logger.error({ err: error }, 'Realtime handler error');
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Unexpected realtime error',
    },
  };
}

function safeAuthError(error: unknown): Error {
  if (error instanceof AppError && error.status === 401) {
    return new Error('UNAUTHENTICATED');
  }
  if (error instanceof AppError) {
    return new Error(error.code);
  }
  return new Error('UNAUTHENTICATED');
}

export function createRealtimeServer(httpServer: HttpServer): RealtimeServer | null {
  if (!env.REALTIME_ENABLED) {
    logger.info('Realtime server disabled by configuration');
    return null;
  }
  if (io) {
    return io;
  }

  io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    RealtimeSocketData
  >(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('CORS_ORIGIN_DENIED'));
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 10_000,
    connectTimeout: env.REALTIME_HANDSHAKE_TIMEOUT_MS,
  });

  io.use((socket: RealtimeSocket, next) => {
    void (async () => {
      try {
        // Never trust query-string tokens. Only handshake.auth.token is accepted.
        const auth = socketAuthSchema.safeParse(socket.handshake.auth);
        if (!auth.success) {
          next(new Error('UNAUTHENTICATED'));
          return;
        }

        const { userId, sessionId } = await authenticateAccessToken(auth.data.token);

        if (registry.countForUser(userId) >= env.REALTIME_MAX_CONNECTIONS_PER_USER) {
          next(new Error('TOO_MANY_CONNECTIONS'));
          return;
        }

        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { displayName: true },
        });
        if (!user) {
          next(new Error('UNAUTHENTICATED'));
          return;
        }

        socket.data.userId = userId;
        socket.data.sessionId = sessionId;
        socket.data.displayName = user.displayName;
        next();
      } catch (error) {
        next(safeAuthError(error));
      }
    })();
  });

  io.on('connection', (socket: RealtimeSocket) => {
    const { userId, sessionId } = socket.data;
    registry.register(socket);
    void socket.join(userRoom(userId));

    logger.info({ socketId: socket.id, userId, sessionId }, 'Realtime socket connected');
    socket.emit('realtime:connected', { v: 1, userId, sessionId });

    socket.on('realtime:join-workspace', async (payload, ack) => {
      try {
        const input = realtimeWorkspaceRoomSchema.parse(payload);
        await getActiveMembership(input.workspaceId, socket.data.userId);
        await socket.join(workspaceRoom(input.workspaceId));
        registry.trackWorkspaceJoin(socket.id, input.workspaceId);
        ack?.({ ok: true, data: { workspaceId: input.workspaceId } });
      } catch (error) {
        ack?.(ackError(error));
      }
    });

    socket.on('realtime:leave-workspace', async (payload, ack) => {
      try {
        const input = realtimeWorkspaceRoomSchema.parse(payload);
        await socket.leave(workspaceRoom(input.workspaceId));
        registry.trackWorkspaceLeave(socket.id, input.workspaceId);
        ack?.({ ok: true, data: { workspaceId: input.workspaceId } });
      } catch (error) {
        ack?.(ackError(error));
      }
    });

    socket.on('realtime:join-project', async (payload, ack) => {
      try {
        const input = realtimeProjectRoomSchema.parse(payload);
        await resolveProjectAccess(input.workspaceId, input.projectId, socket.data.userId);
        await socket.join(projectRoom(input.projectId));
        registry.trackProjectJoin(socket.id, input.projectId, input.workspaceId);
        emitProjectPresence(input.workspaceId, input.projectId);
        ack?.({ ok: true, data: { workspaceId: input.workspaceId, projectId: input.projectId } });
      } catch (error) {
        ack?.(ackError(error));
      }
    });

    socket.on('realtime:leave-project', async (payload, ack) => {
      try {
        const input = realtimeProjectRoomSchema.parse(payload);
        await socket.leave(projectRoom(input.projectId));
        registry.trackProjectLeave(socket.id, input.projectId);
        emitProjectPresence(input.workspaceId, input.projectId);
        ack?.({ ok: true, data: { workspaceId: input.workspaceId, projectId: input.projectId } });
      } catch (error) {
        ack?.(ackError(error));
      }
    });

    socket.on('realtime:join-conversation', async (payload, ack) => {
      try {
        const input = realtimeConversationRoomSchema.parse(payload);
        await getActiveMembership(input.workspaceId, socket.data.userId);
        const conversation = await prisma.chatConversation.findFirst({
          where: { id: input.conversationId, workspaceId: input.workspaceId },
          select: { id: true, type: true },
        });
        if (!conversation) {
          throw new AppError(404, 'CHAT_CONVERSATION_NOT_FOUND', 'Conversation not found');
        }
        if (conversation.type === 'WORKSPACE_DM') {
          const participant = await prisma.chatConversationParticipant.findFirst({
            where: {
              conversationId: conversation.id,
              workspaceId: input.workspaceId,
              userId: socket.data.userId,
            },
            select: { id: true },
          });
          if (!participant) {
            throw new AppError(404, 'CHAT_CONVERSATION_NOT_FOUND', 'Conversation not found');
          }
        }
        await socket.join(conversationRoom(input.conversationId));
        registry.trackConversationJoin(socket.id, input.conversationId, input.workspaceId);
        ack?.({
          ok: true,
          data: { workspaceId: input.workspaceId, conversationId: input.conversationId },
        });
      } catch (error) {
        ack?.(ackError(error));
      }
    });

    socket.on('realtime:leave-conversation', async (payload, ack) => {
      try {
        const input = realtimeConversationRoomSchema.parse(payload);
        await socket.leave(conversationRoom(input.conversationId));
        registry.trackConversationLeave(socket.id, input.conversationId);
        ack?.({
          ok: true,
          data: { workspaceId: input.workspaceId, conversationId: input.conversationId },
        });
      } catch (error) {
        ack?.(ackError(error));
      }
    });

    socket.on('disconnect', (reason) => {
      const affectedProjects = registry.unregister(socket.id);
      for (const project of affectedProjects) {
        emitProjectPresence(project.workspaceId, project.projectId);
      }
      logger.info(
        { socketId: socket.id, userId, sessionId, reason },
        'Realtime socket disconnected',
      );
    });

    socket.on('error', (error) => {
      logger.error({ err: error, socketId: socket.id, userId, sessionId }, 'Realtime socket error');
    });
  });

  registerRealtimeEvictionHandlers({
    disconnectSession: (sessionId: string) => {
      registry.disconnectSession(sessionId, 'SESSION_REVOKED');
    },
    disconnectUser: (userId: string) => {
      registry.disconnectUser(userId, 'SESSION_REVOKED');
    },
    evictUserFromWorkspace: (userId: string, workspaceId: string) => {
      void registry
        .evictUserFromWorkspace(userId, workspaceId, 'WORKSPACE_ACCESS_REVOKED')
        .then((affectedProjects) => {
          for (const project of affectedProjects) {
            emitProjectPresence(project.workspaceId, project.projectId);
          }
        })
        .catch((error: unknown) => {
          logger.error({ err: error, userId, workspaceId }, 'Realtime workspace eviction failed');
        });
    },
    evictUserFromProject: (userId: string, workspaceId: string, projectId: string) => {
      void registry
        .evictUserFromProject(userId, workspaceId, projectId, 'PROJECT_ACCESS_REVOKED')
        .then((affectedProjects) => {
          for (const project of affectedProjects) {
            emitProjectPresence(project.workspaceId, project.projectId);
          }
        })
        .catch((error: unknown) => {
          logger.error(
            { err: error, userId, workspaceId, projectId },
            'Realtime project eviction failed',
          );
        });
    },
  });

  logger.info('Realtime server initialized');
  return io;
}

export function getRealtimeServer(): RealtimeServer | null {
  return io;
}

export async function closeRealtimeServer(): Promise<void> {
  if (!io) return;
  const server = io;
  io = null;
  clearRealtimeEvictionHandlers();
  await server.close();
}
