import { z } from 'zod';

export const REACTION_EMOJIS = ['👍', '❤️', '😄', '🎉', '😕', '👀'] as const;

export const taskCommentParamSchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().min(1),
  taskId: z.string().min(1),
  commentId: z.string().min(1),
});

export const taskCommentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const mentionCandidatesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export const commentBodySchema = z.string().trim().min(1).max(2000);

export const mentionUserIdsSchema = z
  .array(z.string().min(1))
  .max(20)
  .default([])
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'Mention user IDs must be unique',
  });

export const createTaskCommentSchema = z.object({
  body: commentBodySchema,
  mentionUserIds: mentionUserIdsSchema,
});

export const updateTaskCommentSchema = z
  .object({
    body: commentBodySchema.optional(),
    mentionUserIds: mentionUserIdsSchema.optional(),
  })
  .refine((value) => value.body !== undefined || value.mentionUserIds !== undefined, {
    message: 'At least one field must be provided',
  });

export const reactionEmojiSchema = z.enum(REACTION_EMOJIS);

export const addCommentReactionSchema = z.object({
  emoji: reactionEmojiSchema,
});

export const commentReactionParamSchema = taskCommentParamSchema.extend({
  emoji: reactionEmojiSchema,
});

export type CreateTaskCommentInput = z.infer<typeof createTaskCommentSchema>;
export type UpdateTaskCommentInput = z.infer<typeof updateTaskCommentSchema>;
export type TaskCommentListQueryInput = z.infer<typeof taskCommentListQuerySchema>;
export type MentionCandidatesQueryInput = z.infer<typeof mentionCandidatesQuerySchema>;
