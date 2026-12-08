import { describe, expect, it } from 'vitest';
import {
  buildProjectPresencePayload,
  PROJECT_PRESENCE_MAX_VIEWERS,
} from '../src/realtime/realtime-presence.js';
import {
  commentChangedPayloadSchema,
  projectPresencePayloadSchema,
} from '../src/realtime/realtime.schemas.js';

const WORKSPACE_ID = 'clx0000000000000000000001';
const PROJECT_ID = 'clx0000000000000000000002';
const TASK_ID = 'clx0000000000000000000003';
const COMMENT_ID = 'clx0000000000000000000004';
const USER_ID = 'clx0000000000000000000005';

describe('Feature 27 realtime schemas', () => {
  it('accepts comment changed payloads for every action and rejects unknown actions', () => {
    for (const action of ['created', 'updated', 'deleted', 'reaction_updated'] as const) {
      const parsed = commentChangedPayloadSchema.safeParse({
        v: 1,
        action,
        workspaceId: WORKSPACE_ID,
        projectId: PROJECT_ID,
        taskId: TASK_ID,
        commentId: COMMENT_ID,
        actorUserId: USER_ID,
        occurredAt: '2026-12-08T12:00:00.000Z',
      });
      expect(parsed.success).toBe(true);
    }

    const unknownAction = commentChangedPayloadSchema.safeParse({
      v: 1,
      action: 'reacted',
      workspaceId: WORKSPACE_ID,
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      commentId: COMMENT_ID,
      actorUserId: USER_ID,
      occurredAt: '2026-12-08T12:00:00.000Z',
    });
    expect(unknownAction.success).toBe(false);
  });

  it('bounds presence viewer arrays and requires viewerCount to cover the returned viewers', () => {
    const viewers = Array.from({ length: 21 }, (_, index) => ({
      userId: `clx00000000000000000000${String(index).padStart(2, '0')}`,
      displayName: `Viewer ${index}`,
    }));

    const tooMany = projectPresencePayloadSchema.safeParse({
      v: 1,
      workspaceId: WORKSPACE_ID,
      projectId: PROJECT_ID,
      viewers,
      viewerCount: 21,
      occurredAt: '2026-12-08T12:00:00.000Z',
    });
    expect(tooMany.success).toBe(false);

    const countTooSmall = projectPresencePayloadSchema.safeParse({
      v: 1,
      workspaceId: WORKSPACE_ID,
      projectId: PROJECT_ID,
      viewers: viewers.slice(0, 2),
      viewerCount: 1,
      occurredAt: '2026-12-08T12:00:00.000Z',
    });
    expect(countTooSmall.success).toBe(false);

    const valid = projectPresencePayloadSchema.safeParse({
      v: 1,
      workspaceId: WORKSPACE_ID,
      projectId: PROJECT_ID,
      viewers: viewers.slice(0, 2),
      viewerCount: 2,
      occurredAt: '2026-12-08T12:00:00.000Z',
    });
    expect(valid.success).toBe(true);
  });

  it('builds a deduplicated, sorted, capped presence snapshot with a full count', () => {
    const sources = [
      ...Array.from({ length: PROJECT_PRESENCE_MAX_VIEWERS + 5 }, (_, index) => ({
        userId: `clx00000000000000000000${String(index).padStart(2, '0')}`,
        displayName: `Viewer ${String(index).padStart(2, '0')}`,
      })),
      { userId: 'clx0000000000000000000000', displayName: 'Viewer 00' },
    ];

    const snapshot = buildProjectPresencePayload(WORKSPACE_ID, PROJECT_ID, sources);

    expect(snapshot.viewerCount).toBe(PROJECT_PRESENCE_MAX_VIEWERS + 5);
    expect(snapshot.viewers).toHaveLength(PROJECT_PRESENCE_MAX_VIEWERS);
    expect(snapshot.viewers[0]?.displayName).toBe('Viewer 00');
    expect(new Set(snapshot.viewers.map((viewer) => viewer.userId)).size).toBe(
      PROJECT_PRESENCE_MAX_VIEWERS,
    );
    expect(projectPresencePayloadSchema.safeParse(snapshot).success).toBe(true);
  });
});
