import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  createChatMessageSchema,
  createDmSchema,
  listChatMessagesQuerySchema,
  updateChatMessageSchema,
  workspaceChatConversationParamsSchema,
  workspaceChatMessageParamsSchema,
  workspaceChatParamsSchema,
} from '../schemas/chat.schemas.js';
import {
  createOrGetDmConversation,
  deleteMessage,
  editMessage,
  listConversations,
  listMessages,
  sendMessage,
} from '../services/chat.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

type WorkspaceChatParams = { workspaceId: string };
type WorkspaceChatConversationParams = { workspaceId: string; conversationId: string };
type WorkspaceChatMessageParams = {
  workspaceId: string;
  conversationId: string;
  messageId: string;
};
type CreateDmBody = { participantUserId: string };
type ListMessagesQuery = { cursor?: string; limit: number };
type MessageBody = { body: string };

export const chatController = {
  listConversations: [
    validate({ params: workspaceChatParamsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceChatParams>(req, 'params');
        const items = await listConversations(params.workspaceId, userId);
        res.status(200).json({ data: { items } });
      } catch (error) {
        next(error);
      }
    },
  ],

  createDm: [
    validate({ params: workspaceChatParamsSchema, body: createDmSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceChatParams>(req, 'params');
        const body = getValidated<CreateDmBody>(req, 'body');
        const result = await createOrGetDmConversation(
          params.workspaceId,
          userId,
          body.participantUserId,
        );
        res.status(result.created ? 201 : 200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  listMessages: [
    validate({ params: workspaceChatConversationParamsSchema, query: listChatMessagesQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceChatConversationParams>(req, 'params');
        const query = getValidated<ListMessagesQuery>(req, 'query');
        const result = await listMessages(params.workspaceId, params.conversationId, userId, query);
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  sendMessage: [
    validate({ params: workspaceChatConversationParamsSchema, body: createChatMessageSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceChatConversationParams>(req, 'params');
        const body = getValidated<MessageBody>(req, 'body');
        const message = await sendMessage(
          params.workspaceId,
          params.conversationId,
          userId,
          body.body,
        );
        res.status(201).json({ data: { message } });
      } catch (error) {
        next(error);
      }
    },
  ],

  editMessage: [
    validate({ params: workspaceChatMessageParamsSchema, body: updateChatMessageSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceChatMessageParams>(req, 'params');
        const body = getValidated<MessageBody>(req, 'body');
        const message = await editMessage(
          params.workspaceId,
          params.conversationId,
          params.messageId,
          userId,
          body.body,
        );
        res.status(200).json({ data: { message } });
      } catch (error) {
        next(error);
      }
    },
  ],

  deleteMessage: [
    validate({ params: workspaceChatMessageParamsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<WorkspaceChatMessageParams>(req, 'params');
        const message = await deleteMessage(
          params.workspaceId,
          params.conversationId,
          params.messageId,
          userId,
        );
        res.status(200).json({ data: { message } });
      } catch (error) {
        next(error);
      }
    },
  ],
};
