import { logger } from '../lib/logger.js';
import { getRealtimeServer } from './realtime-server.js';
import { projectRoom } from './realtime-rooms.js';
import { taskChangedPayloadSchema } from './realtime.schemas.js';
import type { TaskChangedPayload } from './realtime.types.js';

/**
 * Publishes a committed task change to the authorized project room.
 *
 * Safety rules:
 * - Call only AFTER the DB transaction commits (never inside a transaction).
 * - No-op when realtime is disabled/uninitialized.
 * - Emits only to the server-managed project room (never global/workspace broadcast).
 * - Payload is server-derived and validated; never include descriptions/tokens/secrets.
 * - Emit failures are logged but do not throw because the source-of-truth mutation
 *   has already committed.
 */
export function publishTaskChanged(payload: TaskChangedPayload): void {
  const io = getRealtimeServer();
  if (!io) return;

  const parsed = taskChangedPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    logger.error(
      {
        event: 'task:changed',
        workspaceId: payload.workspaceId,
        projectId: payload.projectId,
        taskId: payload.taskId,
        kind: payload.kind,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          code: issue.code,
        })),
      },
      'Skipped realtime task event: invalid payload',
    );
    return;
  }

  const base: TaskChangedPayload = {
    v: parsed.data.v,
    kind: parsed.data.kind,
    workspaceId: parsed.data.workspaceId,
    projectId: parsed.data.projectId,
    taskId: parsed.data.taskId,
    actorUserId: parsed.data.actorUserId,
    occurredAt: parsed.data.occurredAt,
    task: parsed.data.task,
  };
  const data: TaskChangedPayload =
    parsed.data.changedFields && parsed.data.changedFields.length > 0
      ? { ...base, changedFields: parsed.data.changedFields }
      : base;

  try {
    io.to(projectRoom(data.projectId)).emit('task:changed', data);
  } catch (error) {
    logger.error(
      {
        err: error,
        event: 'task:changed',
        workspaceId: parsed.data.workspaceId,
        projectId: parsed.data.projectId,
        taskId: parsed.data.taskId,
        kind: parsed.data.kind,
      },
      'Failed to publish realtime task event',
    );
  }
}
