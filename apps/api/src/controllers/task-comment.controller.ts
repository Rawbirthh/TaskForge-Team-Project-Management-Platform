import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import { taskParamSchema } from '../schemas/task.schemas.js';
import {
  addCommentReactionSchema,
  commentReactionParamSchema,
  createTaskCommentSchema,
  mentionCandidatesQuerySchema,
  taskCommentListQuerySchema,
  taskCommentParamSchema,
  updateTaskCommentSchema,
} from '../schemas/task-comment.schemas.js';
import {
  addTaskCommentReaction,
  createTaskComment,
  deleteTaskComment,
  listMentionCandidates,
  listTaskComments,
  removeTaskCommentReaction,
  updateTaskComment,
} from '../services/task-comment.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth.userId;
}

type TaskParams = { workspaceId: string; projectId: string; taskId: string };
type CommentParams = TaskParams & { commentId: string };

export const taskCommentController = {
  list: [
    validate({ params: taskParamSchema, query: taskCommentListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<TaskParams>(req, 'params');
        const query = getValidated<ReturnType<typeof taskCommentListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listTaskComments(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
          query,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  mentionCandidates: [
    validate({ params: taskParamSchema, query: mentionCandidatesQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<TaskParams>(req, 'params');
        const query = getValidated<ReturnType<typeof mentionCandidatesQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listMentionCandidates(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
          query,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  create: [
    validate({ params: taskParamSchema, body: createTaskCommentSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<TaskParams>(req, 'params');
        const body = getValidated<ReturnType<typeof createTaskCommentSchema.parse>>(req, 'body');
        const result = await createTaskComment(
          params.workspaceId,
          params.projectId,
          params.taskId,
          userId,
          body,
        );
        res.status(201).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  update: [
    validate({ params: taskCommentParamSchema, body: updateTaskCommentSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<CommentParams>(req, 'params');
        const body = getValidated<ReturnType<typeof updateTaskCommentSchema.parse>>(req, 'body');
        const result = await updateTaskComment(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.commentId,
          userId,
          body,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  remove: [
    validate({ params: taskCommentParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<CommentParams>(req, 'params');
        const result = await deleteTaskComment(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.commentId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  addReaction: [
    validate({ params: taskCommentParamSchema, body: addCommentReactionSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<CommentParams>(req, 'params');
        const body = getValidated<ReturnType<typeof addCommentReactionSchema.parse>>(req, 'body');
        const result = await addTaskCommentReaction(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.commentId,
          userId,
          body.emoji,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  removeReaction: [
    validate({ params: commentReactionParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<
          CommentParams & { emoji: '👍' | '❤️' | '😄' | '🎉' | '😕' | '👀' }
        >(req, 'params');
        const result = await removeTaskCommentReaction(
          params.workspaceId,
          params.projectId,
          params.taskId,
          params.commentId,
          userId,
          params.emoji,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
