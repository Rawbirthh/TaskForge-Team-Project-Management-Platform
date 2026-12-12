import { apiRequest } from '@/lib/api-client';
import type { ChatConversationSummary, ChatMessage, ChatMessagesPage } from '@/types/chat';

export function listChatConversations(workspaceId: string): Promise<ChatConversationSummary[]> {
  return apiRequest<{ items: ChatConversationSummary[] }>(
    `/workspaces/${workspaceId}/chat/conversations`,
  ).then((data) => data.items);
}

export function createOrGetDm(
  workspaceId: string,
  participantUserId: string,
): Promise<{ conversation: ChatConversationSummary; created: boolean }> {
  return apiRequest<{ conversation: ChatConversationSummary; created: boolean }>(
    `/workspaces/${workspaceId}/chat/dm`,
    {
      method: 'POST',
      body: { participantUserId },
    },
  );
}

export function listChatMessages(
  workspaceId: string,
  conversationId: string,
  params?: { cursor?: string; limit?: number },
): Promise<ChatMessagesPage> {
  const search = new URLSearchParams();
  if (params?.limit) search.set('limit', String(params.limit));
  if (params?.cursor) search.set('cursor', params.cursor);
  const suffix = search.toString() ? `?${search.toString()}` : '';
  return apiRequest<ChatMessagesPage>(
    `/workspaces/${workspaceId}/chat/conversations/${conversationId}/messages${suffix}`,
  );
}

export function sendChatMessage(
  workspaceId: string,
  conversationId: string,
  body: string,
): Promise<ChatMessage> {
  return apiRequest<{ message: ChatMessage }>(
    `/workspaces/${workspaceId}/chat/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      body: { body },
    },
  ).then((data) => data.message);
}

export function editChatMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
  body: string,
): Promise<ChatMessage> {
  return apiRequest<{ message: ChatMessage }>(
    `/workspaces/${workspaceId}/chat/conversations/${conversationId}/messages/${messageId}`,
    {
      method: 'PATCH',
      body: { body },
    },
  ).then((data) => data.message);
}

export function deleteChatMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
): Promise<ChatMessage> {
  return apiRequest<{ message: ChatMessage }>(
    `/workspaces/${workspaceId}/chat/conversations/${conversationId}/messages/${messageId}`,
    {
      method: 'DELETE',
    },
  ).then((data) => data.message);
}
