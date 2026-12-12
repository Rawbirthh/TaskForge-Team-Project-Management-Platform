export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function workspaceRoom(workspaceId: string): string {
  return `workspace:${workspaceId}`;
}

export function projectRoom(projectId: string): string {
  return `project:${projectId}`;
}

export function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}
