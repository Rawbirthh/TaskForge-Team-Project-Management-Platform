import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { prisma } from '../lib/prisma.js';
import { getActiveMembership } from './membership.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import { publishChatMessageChanged } from '../realtime/chat-realtime.publisher.js';
import { createNotificationsForRecipients } from './notification.service.js';

const MAX_DM_CONVERSATIONS = 200;
const GENERAL_CHANNEL_NAME = 'General';
const GENERAL_CHANNEL_SLUG = 'general';

type DbClient = Prisma.TransactionClient | typeof prisma;

type ConversationSummaryRow = Prisma.ChatConversationGetPayload<{
  select: {
    id: true;
    workspaceId: true;
    type: true;
    name: true;
    slug: true;
    createdAt: true;
    updatedAt: true;
    participants: {
      select: {
        userId: true;
        user: { select: { id: true; displayName: true } };
      };
    };
  };
}>;

type MessageRow = Prisma.ChatMessageGetPayload<{
  select: {
    id: true;
    workspaceId: true;
    conversationId: true;
    authorUserId: true;
    body: true;
    editedAt: true;
    deletedAt: true;
    createdAt: true;
    updatedAt: true;
    author: { select: { displayName: true } };
  };
}>;

export interface ChatConversationSummaryDto {
  id: string;
  workspaceId: string;
  type: 'WORKSPACE_CHANNEL' | 'WORKSPACE_DM';
  name: string | null;
  slug: string | null;
  createdAt: string;
  updatedAt: string;
  participants: Array<{ userId: string; displayName: string }>;
}

export interface ChatMessageDto {
  id: string;
  workspaceId: string;
  conversationId: string;
  authorUserId: string;
  authorDisplayName: string;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

function mapConversation(row: ConversationSummaryRow): ChatConversationSummaryDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    type: row.type,
    name: row.name,
    slug: row.slug,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    participants: row.participants.map((p) => ({
      userId: p.userId,
      displayName: p.user.displayName,
    })),
  };
}

function mapMessage(row: MessageRow): ChatMessageDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    conversationId: row.conversationId,
    authorUserId: row.authorUserId,
    authorDisplayName: row.author.displayName,
    body: row.deletedAt ? null : row.body,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  };
}

const conversationSummarySelect = {
  id: true,
  workspaceId: true,
  type: true,
  name: true,
  slug: true,
  createdAt: true,
  updatedAt: true,
  participants: {
    select: {
      userId: true,
      user: { select: { id: true, displayName: true } },
    },
    orderBy: [{ joinedAt: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.ChatConversationSelect;

const messageSelect = {
  id: true,
  workspaceId: true,
  conversationId: true,
  authorUserId: true,
  body: true,
  editedAt: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { displayName: true } },
} satisfies Prisma.ChatMessageSelect;

function dmKeyFor(userA: string, userB: string): string {
  return [userA, userB].sort().join(':');
}

async function ensureGeneralConversation(
  db: DbClient,
  workspaceId: string,
): Promise<ConversationSummaryRow> {
  const existing = await db.chatConversation.findFirst({
    where: { workspaceId, type: 'WORKSPACE_CHANNEL', slug: GENERAL_CHANNEL_SLUG },
    select: conversationSummarySelect,
  });
  if (existing) return existing;

  try {
    return await db.chatConversation.create({
      data: {
        workspaceId,
        type: 'WORKSPACE_CHANNEL',
        name: GENERAL_CHANNEL_NAME,
        slug: GENERAL_CHANNEL_SLUG,
      },
      select: conversationSummarySelect,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const raced = await db.chatConversation.findFirst({
        where: { workspaceId, type: 'WORKSPACE_CHANNEL', slug: GENERAL_CHANNEL_SLUG },
        select: conversationSummarySelect,
      });
      if (raced) return raced;
    }
    throw error;
  }
}

async function getAuthorizedConversation(
  workspaceId: string,
  conversationId: string,
  actorUserId: string,
  db: DbClient = prisma,
): Promise<ConversationSummaryRow> {
  await getActiveMembership(workspaceId, actorUserId);

  const conversation = await db.chatConversation.findFirst({
    where: { id: conversationId, workspaceId },
    select: conversationSummarySelect,
  });
  if (!conversation) {
    throw new AppError(404, 'CHAT_CONVERSATION_NOT_FOUND', 'Conversation not found');
  }

  if (conversation.type === 'WORKSPACE_DM') {
    const isParticipant = conversation.participants.some((p) => p.userId === actorUserId);
    if (!isParticipant) {
      throw new AppError(404, 'CHAT_CONVERSATION_NOT_FOUND', 'Conversation not found');
    }
  }

  return conversation;
}

export async function listConversations(
  workspaceId: string,
  actorUserId: string,
): Promise<ChatConversationSummaryDto[]> {
  await getActiveMembership(workspaceId, actorUserId);

  const general = await ensureGeneralConversation(prisma, workspaceId);

  const dmRows = await prisma.chatConversation.findMany({
    where: {
      workspaceId,
      type: 'WORKSPACE_DM',
      participants: { some: { userId: actorUserId, workspaceId } },
    },
    select: conversationSummarySelect,
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: MAX_DM_CONVERSATIONS,
  });

  // Only DMs where actor is participant are returned by query; map directly.
  return [mapConversation(general), ...dmRows.map(mapConversation)];
}

export async function createOrGetDmConversation(
  workspaceId: string,
  actorUserId: string,
  participantUserId: string,
): Promise<{ conversation: ChatConversationSummaryDto; created: boolean }> {
  await getActiveMembership(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);

  if (participantUserId === actorUserId) {
    throw new AppError(400, 'CHAT_DM_SELF_NOT_ALLOWED', 'Cannot start a DM with yourself');
  }

  // Ensure target is an active workspace member in same workspace.
  const target = await prisma.workspaceMembership.findFirst({
    where: { workspaceId, userId: participantUserId, status: 'ACTIVE' },
    select: { userId: true },
  });
  if (!target) {
    throw new AppError(
      400,
      'CHAT_DM_PARTICIPANT_INVALID',
      'Participant is not an active workspace member',
    );
  }

  const dmKey = dmKeyFor(actorUserId, participantUserId);

  const existing = await prisma.chatConversation.findFirst({
    where: { workspaceId, type: 'WORKSPACE_DM', dmKey },
    select: conversationSummarySelect,
  });
  if (existing) {
    // Ensure actor can see it (they should if key matches, but be safe).
    const isParticipant = existing.participants.some((p) => p.userId === actorUserId);
    if (!isParticipant) {
      throw new AppError(404, 'CHAT_CONVERSATION_NOT_FOUND', 'Conversation not found');
    }
    return { conversation: mapConversation(existing), created: false };
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      // Re-check inside transaction for race safety.
      const actorMembership = await tx.workspaceMembership.findFirst({
        where: { workspaceId, userId: actorUserId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!actorMembership) {
        throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
      }
      const targetMembership = await tx.workspaceMembership.findFirst({
        where: { workspaceId, userId: participantUserId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!targetMembership) {
        throw new AppError(
          400,
          'CHAT_DM_PARTICIPANT_INVALID',
          'Participant is not an active workspace member',
        );
      }

      const conversation = await tx.chatConversation.create({
        data: {
          workspaceId,
          type: 'WORKSPACE_DM',
          dmKey,
          createdByUserId: actorUserId,
          participants: {
            create: [
              { workspaceId, userId: actorUserId },
              { workspaceId, userId: participantUserId },
            ],
          },
        },
        select: conversationSummarySelect,
      });
      return conversation;
    });

    return { conversation: mapConversation(created), created: true };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const raced = await prisma.chatConversation.findFirst({
        where: { workspaceId, type: 'WORKSPACE_DM', dmKey },
        select: conversationSummarySelect,
      });
      if (raced && raced.participants.some((p) => p.userId === actorUserId)) {
        return { conversation: mapConversation(raced), created: false };
      }
    }
    throw error;
  }
}

export async function listMessages(
  workspaceId: string,
  conversationId: string,
  actorUserId: string,
  query: { cursor?: string; limit: number },
): Promise<{ items: ChatMessageDto[]; nextCursor: string | null; hasMore: boolean }> {
  await getAuthorizedConversation(workspaceId, conversationId, actorUserId);

  if (query.cursor) {
    const cursorRow = await prisma.chatMessage.findFirst({
      where: { id: query.cursor, workspaceId, conversationId },
      select: { id: true },
    });
    if (!cursorRow) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid cursor');
    }
  }

  const take = query.limit + 1;
  const rows = await prisma.chatMessage.findMany({
    where: {
      workspaceId,
      conversationId,
    },
    select: messageSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    ...(query.cursor
      ? {
          cursor: { id: query.cursor },
          skip: 1,
        }
      : {}),
  });

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const ascending = [...page].reverse().map(mapMessage);
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;

  return { items: ascending, nextCursor, hasMore };
}

export async function sendMessage(
  workspaceId: string,
  conversationId: string,
  actorUserId: string,
  body: string,
): Promise<ChatMessageDto> {
  await getActiveMembership(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);

  const result = await prisma.$transaction(async (tx) => {
    const conversation = await getAuthorizedConversation(
      workspaceId,
      conversationId,
      actorUserId,
      tx,
    );
    const created = await tx.chatMessage.create({
      data: {
        workspaceId,
        conversationId: conversation.id,
        authorUserId: actorUserId,
        body,
      },
      select: messageSelect,
    });

    await tx.chatConversation.update({
      where: { id: conversation.id },
      data: { updatedAt: new Date() },
      select: { id: true },
    });

    return { created, conversation };
  });

  const dto = mapMessage(result.created);
  publishChatMessageChanged({
    action: 'created',
    workspaceId,
    conversationId,
    messageId: dto.id,
    actorUserId,
    occurredAt: dto.createdAt,
    message: dto,
  });

  // Minimal DM notification (no message body). Channel notifications intentionally omitted to avoid spam.
  if (result.conversation.type === 'WORKSPACE_DM') {
    const recipientIds = result.conversation.participants
      .map((p) => p.userId)
      .filter((id) => id !== actorUserId);
    if (recipientIds.length > 0) {
      await createNotificationsForRecipients(
        recipientIds.map((recipientUserId) => ({
          recipientUserId,
          actorUserId,
          type: 'CHAT_DM_MESSAGE' as const,
          workspaceId,
          dedupeKey: `chat:dm:${dto.id}:${recipientUserId}`,
          payload: {
            conversationId,
            messageId: dto.id,
            senderDisplayName: dto.authorDisplayName,
          },
        })),
      );
    }
  }

  return dto;
}
export async function editMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
  actorUserId: string,
  body: string,
): Promise<ChatMessageDto> {
  await getActiveMembership(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  await getAuthorizedConversation(workspaceId, conversationId, actorUserId);

  const existing = await prisma.chatMessage.findFirst({
    where: { id: messageId, workspaceId, conversationId },
    select: { id: true, authorUserId: true, deletedAt: true },
  });
  if (!existing) {
    throw new AppError(404, 'CHAT_MESSAGE_NOT_FOUND', 'Message not found');
  }
  if (existing.authorUserId !== actorUserId) {
    throw new AppError(403, 'CHAT_MESSAGE_FORBIDDEN', 'You can only edit your own messages');
  }
  if (existing.deletedAt) {
    throw new AppError(409, 'CHAT_MESSAGE_DELETED', 'Cannot edit a deleted message');
  }

  const updated = await prisma.chatMessage.update({
    where: { id: messageId },
    data: { body, editedAt: new Date() },
    select: messageSelect,
  });

  const dto = mapMessage(updated);
  publishChatMessageChanged({
    action: 'updated',
    workspaceId,
    conversationId,
    messageId: dto.id,
    actorUserId,
    occurredAt: dto.editedAt ?? dto.createdAt,
    message: dto,
  });
  return dto;
}

export async function deleteMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
  actorUserId: string,
): Promise<ChatMessageDto> {
  await getActiveMembership(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  await getAuthorizedConversation(workspaceId, conversationId, actorUserId);

  const existing = await prisma.chatMessage.findFirst({
    where: { id: messageId, workspaceId, conversationId },
    select: { id: true, authorUserId: true, deletedAt: true },
  });
  if (!existing) {
    throw new AppError(404, 'CHAT_MESSAGE_NOT_FOUND', 'Message not found');
  }
  if (existing.authorUserId !== actorUserId) {
    throw new AppError(403, 'CHAT_MESSAGE_FORBIDDEN', 'You can only delete your own messages');
  }
  if (existing.deletedAt) {
    const already = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: messageSelect,
    });
    if (!already) throw new AppError(404, 'CHAT_MESSAGE_NOT_FOUND', 'Message not found');
    return mapMessage(already);
  }

  const deleted = await prisma.chatMessage.update({
    where: { id: messageId },
    data: {
      body: '',
      deletedAt: new Date(),
      deletedByUserId: actorUserId,
    },
    select: messageSelect,
  });

  const dto = mapMessage(deleted);
  publishChatMessageChanged({
    action: 'deleted',
    workspaceId,
    conversationId,
    messageId: dto.id,
    actorUserId,
    occurredAt: dto.deletedAt ?? new Date().toISOString(),
    message: dto,
  });
  return dto;
}
