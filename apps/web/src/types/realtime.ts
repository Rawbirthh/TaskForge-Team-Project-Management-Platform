export type RealtimeAck<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export interface RealtimeConnectedPayload {
  v: 1;
  userId: string;
  sessionId: string;
}

export interface RealtimeAuthorizationRevokedPayload {
  v: 1;
  scope: 'session' | 'workspace' | 'project';
  workspaceId?: string;
  projectId?: string;
  reason: 'SESSION_REVOKED' | 'WORKSPACE_ACCESS_REVOKED' | 'PROJECT_ACCESS_REVOKED';
}

export interface WorkspaceRoomData {
  workspaceId: string;
}

export interface ProjectRoomData {
  workspaceId: string;
  projectId: string;
}

export interface RealtimeServerToClientEvents {
  'realtime:connected': (payload: RealtimeConnectedPayload) => void;
  'realtime:error': (payload: { v: 1; code: string; message: string; requestId?: string }) => void;
  'realtime:authorization-revoked': (payload: RealtimeAuthorizationRevokedPayload) => void;
}

export interface RealtimeClientToServerEvents {
  'realtime:join-workspace': (
    payload: { v: 1; workspaceId: string },
    ack?: (response: RealtimeAck<WorkspaceRoomData>) => void,
  ) => void;
  'realtime:leave-workspace': (
    payload: { v: 1; workspaceId: string },
    ack?: (response: RealtimeAck<WorkspaceRoomData>) => void,
  ) => void;
  'realtime:join-project': (
    payload: { v: 1; workspaceId: string; projectId: string },
    ack?: (response: RealtimeAck<ProjectRoomData>) => void,
  ) => void;
  'realtime:leave-project': (
    payload: { v: 1; workspaceId: string; projectId: string },
    ack?: (response: RealtimeAck<ProjectRoomData>) => void,
  ) => void;
}
