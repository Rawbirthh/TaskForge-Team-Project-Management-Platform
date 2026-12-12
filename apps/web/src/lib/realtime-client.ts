import { io, type Socket } from 'socket.io-client';
import { getAccessToken, refreshAccessToken } from '@/lib/api-client';
import type {
  ConversationRoomData,
  RealtimeAck,
  RealtimeClientToServerEvents,
  RealtimeServerToClientEvents,
  ProjectRoomData,
  WorkspaceRoomData,
} from '@/types/realtime';

export type RealtimeSocket = Socket<RealtimeServerToClientEvents, RealtimeClientToServerEvents>;

let socket: RealtimeSocket | null = null;
let refreshAttempted = false;

function realtimeBaseUrl(): string {
  // VITE_API_BASE_URL is like http://localhost:4000/api/v1; Socket.IO connects to origin.
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }
  return window.location.origin;
}

export function getRealtimeSocket(): RealtimeSocket | null {
  return socket;
}

export function connectRealtime(): RealtimeSocket | null {
  const token = getAccessToken();
  if (!token) return null;
  if (socket) return socket;

  socket = io(realtimeBaseUrl(), {
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: 5,
    auth: { token },
  });

  socket.on('connect', () => {
    refreshAttempted = false;
  });

  socket.on('connect_error', async () => {
    if (refreshAttempted) return;
    refreshAttempted = true;
    const refreshed = await refreshAccessToken();
    if (refreshed && socket) {
      socket.auth = { token: refreshed };
      socket.connect();
    }
  });

  return socket;
}

export function disconnectRealtime(): void {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
  refreshAttempted = false;
}

export async function joinWorkspaceRoom(
  workspaceId: string,
): Promise<RealtimeAck<WorkspaceRoomData>> {
  const s = connectRealtime();
  if (!s) return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not authenticated' } };
  return (await s.emitWithAck('realtime:join-workspace', {
    v: 1,
    workspaceId,
  })) as RealtimeAck<WorkspaceRoomData>;
}

export async function leaveWorkspaceRoom(
  workspaceId: string,
): Promise<RealtimeAck<WorkspaceRoomData>> {
  const s = getRealtimeSocket();
  if (!s) return { ok: true, data: { workspaceId } };
  return (await s.emitWithAck('realtime:leave-workspace', {
    v: 1,
    workspaceId,
  })) as RealtimeAck<WorkspaceRoomData>;
}

export async function joinProjectRoom(
  workspaceId: string,
  projectId: string,
): Promise<RealtimeAck<ProjectRoomData>> {
  const s = connectRealtime();
  if (!s) {
    return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not authenticated' } };
  }
  return (await s.emitWithAck('realtime:join-project', {
    v: 1,
    workspaceId,
    projectId,
  })) as RealtimeAck<ProjectRoomData>;
}

export async function leaveProjectRoom(
  workspaceId: string,
  projectId: string,
): Promise<RealtimeAck<ProjectRoomData>> {
  const s = getRealtimeSocket();
  if (!s) return { ok: true, data: { workspaceId, projectId } };
  return (await s.emitWithAck('realtime:leave-project', {
    v: 1,
    workspaceId,
    projectId,
  })) as RealtimeAck<ProjectRoomData>;
}

export async function joinConversationRoom(
  workspaceId: string,
  conversationId: string,
): Promise<RealtimeAck<ConversationRoomData>> {
  const s = connectRealtime();
  if (!s) {
    return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not authenticated' } };
  }
  return (await s.emitWithAck('realtime:join-conversation', {
    v: 1,
    workspaceId,
    conversationId,
  })) as RealtimeAck<ConversationRoomData>;
}

export async function leaveConversationRoom(
  workspaceId: string,
  conversationId: string,
): Promise<RealtimeAck<ConversationRoomData>> {
  const s = getRealtimeSocket();
  if (!s) return { ok: true, data: { workspaceId, conversationId } };
  return (await s.emitWithAck('realtime:leave-conversation', {
    v: 1,
    workspaceId,
    conversationId,
  })) as RealtimeAck<ConversationRoomData>;
}
