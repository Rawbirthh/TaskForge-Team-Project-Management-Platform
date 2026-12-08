import type { PresenceViewer, ProjectPresencePayload } from './realtime.types.js';

export const PROJECT_PRESENCE_MAX_VIEWERS = 20;

export interface PresenceViewerSource {
  userId: string;
  displayName: string;
}

/**
 * Builds a complete, bounded presence snapshot for one project.
 *
 * Presence is ephemeral and only describes currently authorized project-room
 * viewers. Callers must never treat this snapshot as authorization.
 */
export function buildProjectPresencePayload(
  workspaceId: string,
  projectId: string,
  sources: PresenceViewerSource[],
): ProjectPresencePayload {
  const uniqueByUserId = new Map<string, string>();
  for (const source of sources) {
    if (!uniqueByUserId.has(source.userId)) {
      uniqueByUserId.set(source.userId, source.displayName);
    }
  }

  const viewers: PresenceViewer[] = [...uniqueByUserId.entries()]
    .map(([userId, displayName]) => ({ userId, displayName }))
    .sort(
      (left, right) =>
        left.displayName.localeCompare(right.displayName) ||
        left.userId.localeCompare(right.userId),
    );

  return {
    v: 1,
    workspaceId,
    projectId,
    viewers: viewers.slice(0, PROJECT_PRESENCE_MAX_VIEWERS),
    viewerCount: viewers.length,
    occurredAt: new Date().toISOString(),
  };
}
