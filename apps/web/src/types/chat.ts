export type ChatConversationType = 'WORKSPACE_CHANNEL' | 'WORKSPACE_DM';

export interface ChatParticipant {
  userId: string;
  displayName: string;
}

export interface ChatConversationSummary {
  id: string;
  workspaceId: string;
  type: ChatConversationType;
  name: string | null;
  slug: string | null;
  createdAt: string;
  updatedAt: string;
  participants: ChatParticipant[];
}

export interface ChatMessage {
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

export interface ChatMessagesPage {
  items: ChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}
