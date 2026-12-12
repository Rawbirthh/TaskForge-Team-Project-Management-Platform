import type { Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  InterServerEvents,
  RealtimeAuthorizationRevokedPayload,
  RealtimeSocketData,
  ServerToClientEvents,
} from './realtime.types.js';
import type { PresenceViewerSource } from './realtime-presence.js';
import { conversationRoom, projectRoom, workspaceRoom } from './realtime-rooms.js';

export type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;

export interface ProjectRoomRef {
  workspaceId: string;
  projectId: string;
}

export interface ConversationRoomRef {
  workspaceId: string;
  conversationId: string;
}

interface SocketMeta {
  userId: string;
  sessionId: string;
  displayName: string;
  workspaceIds: Set<string>;
  // projectId -> workspaceId (workspaceId needed for workspace-scoped eviction)
  projectIds: Map<string, string>;
  // conversationId -> workspaceId (workspaceId needed for workspace-scoped eviction)
  conversationIds: Map<string, string>;
}

function uniqueProjectRoomRefs(refs: ProjectRoomRef[]): ProjectRoomRef[] {
  const unique = new Map<string, ProjectRoomRef>();
  for (const ref of refs) {
    unique.set(`${ref.workspaceId}:${ref.projectId}`, ref);
  }
  return [...unique.values()];
}

// (reserved) conversation refs are tracked per socket; workspace eviction leaves matching rooms directly.

export class RealtimeRegistry {
  private readonly socketsById = new Map<string, RealtimeSocket>();
  private readonly metaBySocketId = new Map<string, SocketMeta>();
  private readonly socketIdsByUserId = new Map<string, Set<string>>();
  private readonly socketIdsBySessionId = new Map<string, Set<string>>();

  register(socket: RealtimeSocket): void {
    const { userId, sessionId, displayName } = socket.data;
    this.socketsById.set(socket.id, socket);
    this.metaBySocketId.set(socket.id, {
      userId,
      sessionId,
      displayName,
      workspaceIds: new Set(),
      projectIds: new Map(),
      conversationIds: new Map(),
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

  unregister(socketId: string): ProjectRoomRef[] {
    const meta = this.metaBySocketId.get(socketId);
    const affectedProjects = meta
      ? uniqueProjectRoomRefs(
          [...meta.projectIds.entries()].map(([projectId, workspaceId]) => ({
            workspaceId,
            projectId,
          })),
        )
      : [];

    this.socketsById.delete(socketId);
    this.metaBySocketId.delete(socketId);
    if (!meta) return affectedProjects;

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

    return affectedProjects;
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

  trackConversationJoin(socketId: string, conversationId: string, workspaceId: string): void {
    this.metaBySocketId.get(socketId)?.conversationIds.set(conversationId, workspaceId);
  }

  trackConversationLeave(socketId: string, conversationId: string): void {
    this.metaBySocketId.get(socketId)?.conversationIds.delete(conversationId);
  }

  getProjectViewers(projectId: string): PresenceViewerSource[] {
    const uniqueByUserId = new Map<string, string>();
    for (const meta of this.metaBySocketId.values()) {
      if (!meta.projectIds.has(projectId)) continue;
      if (!uniqueByUserId.has(meta.userId)) {
        uniqueByUserId.set(meta.userId, meta.displayName);
      }
    }
    return [...uniqueByUserId.entries()].map(([userId, displayName]) => ({
      userId,
      displayName,
    }));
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

  async evictUserFromWorkspace(
    userId: string,
    workspaceId: string,
    reason: RealtimeAuthorizationRevokedPayload['reason'],
  ): Promise<ProjectRoomRef[]> {
    const ids = this.socketIdsByUserId.get(userId);
    if (!ids) return [];
    const affectedProjects: ProjectRoomRef[] = [];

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
        await socket.leave(workspaceRoom(workspaceId));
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
        await socket.leave(projectRoom(projectId));
        meta.projectIds.delete(projectId);
        affectedProjects.push({ workspaceId, projectId });
      }

      for (const [conversationId, conversationWorkspaceId] of [...meta.conversationIds.entries()]) {
        if (conversationWorkspaceId !== workspaceId) continue;
        socket.emit('realtime:authorization-revoked', {
          v: 1,
          scope: 'workspace',
          workspaceId,
          reason,
        });
        await socket.leave(conversationRoom(conversationId));
        meta.conversationIds.delete(conversationId);
      }
    }

    return uniqueProjectRoomRefs(affectedProjects);
  }

  async evictUserFromProject(
    userId: string,
    workspaceId: string,
    projectId: string,
    reason: RealtimeAuthorizationRevokedPayload['reason'],
  ): Promise<ProjectRoomRef[]> {
    const ids = this.socketIdsByUserId.get(userId);
    if (!ids) return [];
    const affectedProjects: ProjectRoomRef[] = [];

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
      await socket.leave(projectRoom(projectId));
      meta.projectIds.delete(projectId);
      affectedProjects.push({ workspaceId, projectId });
    }

    return uniqueProjectRoomRefs(affectedProjects);
  }
}
