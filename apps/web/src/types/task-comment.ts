export const REACTION_EMOJIS = ['👍', '❤️', '😄', '🎉', '😕', '👀'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface CommentAuthor {
  id: string;
  displayName: string;
}

export interface CommentMention {
  id: string;
  displayName: string;
}

export interface CommentReaction {
  emoji: ReactionEmoji;
  count: number;
  reactedByCurrentUser: boolean;
  reactors: { id: string; displayName: string }[];
}

export interface TaskComment {
  id: string;
  taskId: string;
  author: CommentAuthor;
  body: string | null;
  mentions: CommentMention[];
  reactions: CommentReaction[];
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isDeleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canReact: boolean;
}

export interface TaskCommentListResponse {
  items: TaskComment[];
  page: number;
  limit: number;
  total: number;
}

export interface MentionCandidate {
  id: string;
  displayName: string;
}
