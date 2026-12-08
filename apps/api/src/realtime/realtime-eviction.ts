export type RealtimeEvictionHandlers = {
  disconnectSession: (sessionId: string) => void;
  disconnectUser: (userId: string) => void;
  evictUserFromWorkspace: (userId: string, workspaceId: string) => void;
  evictUserFromProject: (userId: string, workspaceId: string, projectId: string) => void;
};

const noopHandlers: RealtimeEvictionHandlers = {
  disconnectSession: () => undefined,
  disconnectUser: () => undefined,
  evictUserFromWorkspace: () => undefined,
  evictUserFromProject: () => undefined,
};

let handlers: RealtimeEvictionHandlers = noopHandlers;

export function registerRealtimeEvictionHandlers(next: RealtimeEvictionHandlers): void {
  handlers = next;
}

export function clearRealtimeEvictionHandlers(): void {
  handlers = noopHandlers;
}

export function disconnectRealtimeSession(sessionId: string): void {
  handlers.disconnectSession(sessionId);
}

export function disconnectRealtimeUser(userId: string): void {
  handlers.disconnectUser(userId);
}

export function evictRealtimeUserFromWorkspace(userId: string, workspaceId: string): void {
  handlers.evictUserFromWorkspace(userId, workspaceId);
}

export function evictRealtimeUserFromProject(
  userId: string,
  workspaceId: string,
  projectId: string,
): void {
  handlers.evictUserFromProject(userId, workspaceId, projectId);
}
