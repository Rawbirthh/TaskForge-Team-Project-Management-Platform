import { logger } from '../lib/logger.js';
import { getRealtimeServer } from './realtime-server.js';
import { conversationRoom } from './realtime-rooms.js';
import { chatMessageChangedPayloadSchema } from './realtime.schemas.js';
import type { ChatMessageChangedPayload, ChatMessageRealtimeDto } from './realtime.types.js';

export type ChatMessageChangedAction = ChatMessageChangedPayload['action'];

export interface PublishChatMessageChangedInput {
  action: ChatMessageChangedAction;
  workspaceId: string;
  conversationId: string;
  messageId: string;
  actorUserId: string;
  occurredAt: string;
  message: {
    id: string;
    workspaceId: string;
    conversationId: string;
    authorUserId: string;
    authorDisplayName: string;
    body: string | null;
    createdAt: string;
    editedAt: string | null;
    deletedAt: string | null;
  };
}

function eventNameFor(
  action: ChatMessageChangedAction,
): 'chat:message-created' | 'chat:message-updated' | 'chat:message-deleted' {
  switch (action) {
    case 'created':
      return 'chat:message-created';
    case 'updated':
      return 'chat:message-updated';
    case 'deleted':
      return 'chat:message-deleted';
  }
}

/**
 * Publishes a committed chat message change to the authorized conversation room.
 * Call only after DB commit. No-op when realtime is unavailable.
 */
export function publishChatMessageChanged(input: PublishChatMessageChangedInput): void {
  const io = getRealtimeServer();
  if (!io) return;

  const message: ChatMessageRealtimeDto = {
    id: input.message.id,
    conversationId: input.message.conversationId,
    workspaceId: input.message.workspaceId,
    authorUserId: input.message.authorUserId,
    authorDisplayName: input.message.authorDisplayName,
    body: input.message.body,
    createdAt: input.message.createdAt,
    editedAt: input.message.editedAt,
    deletedAt: input.message.deletedAt,
  };

  const payload: ChatMessageChangedPayload = {
    v: 1,
    action: input.action,
    workspaceId: input.workspaceId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    actorUserId: input.actorUserId,
    occurredAt: input.occurredAt,
    message,
  };

  const parsed = chatMessageChangedPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    logger.error(
      {
        event: eventNameFor(input.action),
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        messageId: input.messageId,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          code: issue.code,
        })),
      },
      'Skipped realtime chat event: invalid payload',
    );
    return;
  }

  try {
    io.to(conversationRoom(input.conversationId)).emit(eventNameFor(input.action), parsed.data);
  } catch (error) {
    logger.error(
      {
        err: error,
        event: eventNameFor(input.action),
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        messageId: input.messageId,
      },
      'Failed to publish realtime chat event',
    );
  }
}
