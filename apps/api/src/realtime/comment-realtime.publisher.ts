import { logger } from '../lib/logger.js';
import { getRealtimeServer } from './realtime-server.js';
import { projectRoom } from './realtime-rooms.js';
import { commentChangedPayloadSchema } from './realtime.schemas.js';
import type { CommentChangedPayload } from './realtime.types.js';

/**
 * Publishes a committed comment change to the authorized project room.
 *
 * Safety rules:
 * - Call only AFTER the comment DB transaction commits (never inside a transaction).
 * - No-op when realtime is disabled/uninitialized.
 * - Emits only to the server-managed project room (never global/workspace broadcast).
 * - Payload is identifiers + action only; never include comment bodies, mentions, or reactions.
 * - Emit failures are logged but do not throw because the source-of-truth mutation
 *   has already committed.
 */
export function publishCommentChanged(payload: CommentChangedPayload): void {
  const io = getRealtimeServer();
  if (!io) return;

  const parsed = commentChangedPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    logger.error(
      {
        event: 'comment:changed',
        workspaceId: payload.workspaceId,
        projectId: payload.projectId,
        taskId: payload.taskId,
        commentId: payload.commentId,
        action: payload.action,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          code: issue.code,
        })),
      },
      'Skipped realtime comment event: invalid payload',
    );
    return;
  }

  try {
    io.to(projectRoom(parsed.data.projectId)).emit('comment:changed', parsed.data);
  } catch (error) {
    logger.error(
      {
        err: error,
        event: 'comment:changed',
        workspaceId: parsed.data.workspaceId,
        projectId: parsed.data.projectId,
        taskId: parsed.data.taskId,
        commentId: parsed.data.commentId,
        action: parsed.data.action,
      },
      'Failed to publish realtime comment event',
    );
  }
}
