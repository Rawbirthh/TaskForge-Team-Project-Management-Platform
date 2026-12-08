import type { Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  InterServerEvents,
  RealtimeAuthorizationRevokedPayload,
  RealtimeSocketData,
  ServerToClientEvents,
} from './realtime.types.js';
import { projectRoom, workspaceRoom } from './realtime-rooms.js';

export type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;

interface SocketMeta {
  userId: string;
  sessionId: string;
  workspaceIds: Set<string>;
  // projectId -> workspaceId (workspaceId needed for workspace-scoped eviction)
  projectIds: Map<string, string>;
}

export class RealtimeRegistry {
  private readonly socketsById = new Map<string, RealtimeSocket>();
  private readonly metaBySocketId = new Map<string, SocketMeta>();
  private readonly socketIdsByUserId = new Map<string, Set<string>>();
  private readonly socketIdsBySessionId = new Map<string, Set<string>>();

  register(socket: RealtimeSocket): void {
    const { userId, sessionId } = socket.data;
    this.socketsById.set(socket.id, socket);
    this.metaBySocketId.set(socket.id, {
      userId,
      sessionId,
      workspaceIds: new Set(),
      projectIds: new Map(),
    });

    let userSet = this.socketIdsByUserId.get(userId);
    if (!userSet) {
      userSet = new Set();
      this.socketIdsByUserId.set(userId, userSet);
    }
    userSet.add(socket.id);

    let sessionSet = this.socketIdsBySessionId.get(sessionId);
    if (!sessionSet) {
      sessionSet = new Set();
      this.socketIdsBySessionId.set(sessionId, sessionSet);
    }
    sessionSet.add(socket.id);
  }

  unregister(socketId: string): void {
    const meta = this.metaBySocketId.get(socketId);
    this.socketsById.delete(socketId);
    this.metaBySocketId.delete(socketId);
    if (!meta) return;

    const userSet = this.socketIdsByUserId.get(meta.userId);
    if (userSet) {
      userSet.delete(socketId);
      if (userSet.size === 0) this.socketIdsByUserId.delete(meta.userId);
    }

    const sessionSet = this.socketIdsBySessionId.get(meta.sessionId);
    if (sessionSet) {
      sessionSet.delete(socketId);
      if (sessionSet.size === 0) this.socketIdsBySessionId.delete(meta.sessionId);
    }
  }

  countForUser(userId: string): number {
    return this.socketIdsByUserId.get(userId)?.size ?? 0;
  }

  trackWorkspaceJoin(socketId: string, workspaceId: string): void {
    this.metaBySocketId.get(socketId)?.workspaceIds.add(workspaceId);
  }

  trackWorkspaceLeave(socketId: string, workspaceId: string): void {
    this.metaBySocketId.get(socketId)?.workspaceIds.delete(workspaceId);
  }

  trackProjectJoin(socketId: string, projectId: string, workspaceId: string): void {
    this.metaBySocketId.get(socketId)?.projectIds.set(projectId, workspaceId);
  }

  trackProjectLeave(socketId: string, projectId: string): void {
    this.metaBySocketId.get(socketId)?.projectIds.delete(projectId);
  }

  disconnectSession(
    sessionId: string,
    reason: RealtimeAuthorizationRevokedPayload['reason'],
  ): void {
    const ids = this.socketIdsBySessionId.get(sessionId);
    if (!ids) return;
    for (const socketId of [...ids]) {
      const socket = this.socketsById.get(socketId);
      if (!socket) continue;
      socket.emit('realtime:authorization-revoked', {
        v: 1,
        scope: 'session',
        reason,
      });
      socket.disconnect(true);
    }
  }

  disconnectUser(userId: string, reason: RealtimeAuthorizationRevokedPayload['reason']): void {
    const ids = this.socketIdsByUserId.get(userId);
    if (!ids) return;
    for (const socketId of [...ids]) {
      const socket = this.socketsById.get(socketId);
      if (!socket) continue;
      socket.emit('realtime:authorization-revoked', {
        v: 1,
        scope: 'session',
        reason,
      });
      socket.disconnect(true);
    }
  }

  evictUserFromWorkspace(
    userId: string,
    workspaceId: string,
    reason: RealtimeAuthorizationRevokedPayload['reason'],
  ): void {
    const ids = this.socketIdsByUserId.get(userId);
    if (!ids) return;
    for (const socketId of ids) {
      const socket = this.socketsById.get(socketId);
      const meta = this.metaBySocketId.get(socketId);
      if (!socket || !meta) continue;

      if (meta.workspaceIds.has(workspaceId)) {
        socket.emit('realtime:authorization-revoked', {
          v: 1,
          scope: 'workspace',
          workspaceId,
          reason,
        });
        void socket.leave(workspaceRoom(workspaceId));
        meta.workspaceIds.delete(workspaceId);
      }

      for (const [projectId, projectWorkspaceId] of [...meta.projectIds.entries()]) {
        if (projectWorkspaceId !== workspaceId) continue;
        socket.emit('realtime:authorization-revoked', {
          v: 1,
          scope: 'project',
          workspaceId,
          projectId,
          reason,
        });
        void socket.leave(projectRoom(projectId));
        meta.projectIds.delete(projectId);
      }
    }
  }

  evictUserFromProject(
    userId: string,
    workspaceId: string,
    projectId: string,
    reason: RealtimeAuthorizationRevokedPayload['reason'],
  ): void {
    const ids = this.socketIdsByUserId.get(userId);
    if (!ids) return;
    for (const socketId of ids) {
      const socket = this.socketsById.get(socketId);
      const meta = this.metaBySocketId.get(socketId);
      if (!socket || !meta) continue;
      if (!meta.projectIds.has(projectId)) continue;

      socket.emit('realtime:authorization-revoked', {
        v: 1,
        scope: 'project',
        workspaceId,
        projectId,
        reason,
      });
      void socket.leave(projectRoom(projectId));
      meta.projectIds.delete(projectId);
    }
  }
}
