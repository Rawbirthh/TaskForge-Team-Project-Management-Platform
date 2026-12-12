import { z } from 'zod';

export const workspaceChatParamsSchema = z.object({
  workspaceId: z.string().cuid(),
});

export const workspaceChatConversationParamsSchema = workspaceChatParamsSchema.extend({
  conversationId: z.string().cuid(),
});

export const workspaceChatMessageParamsSchema = workspaceChatConversationParamsSchema.extend({
  messageId: z.string().cuid(),
});

export const createDmSchema = z.object({
  participantUserId: z.string().cuid(),
});

export const listChatMessagesQuerySchema = z.object({
  cursor: z.string().cuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const createChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

export const updateChatMessageSchema = createChatMessageSchema;

export type WorkspaceChatParams = z.infer<typeof workspaceChatParamsSchema>;
export type WorkspaceChatConversationParams = z.infer<typeof workspaceChatConversationParamsSchema>;
export type WorkspaceChatMessageParams = z.infer<typeof workspaceChatMessageParamsSchema>;
export type CreateDmInput = z.infer<typeof createDmSchema>;
export type ListChatMessagesQueryInput = z.infer<typeof listChatMessagesQuerySchema>;
export type CreateChatMessageInput = z.infer<typeof createChatMessageSchema>;
export type UpdateChatMessageInput = z.infer<typeof updateChatMessageSchema>;
