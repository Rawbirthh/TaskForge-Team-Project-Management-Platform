import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { validate, getValidated } from '../middleware/validate.js';
import {
  createTaskRecurrenceSchema,
  listRecurrencesQuerySchema,
  recurrenceItemParamsSchema,
  recurrenceParamsSchema,
  updateTaskRecurrenceSchema,
} from '../schemas/task-recurrence.schemas.js';
import type {
  CreateTaskRecurrenceInput,
  ListRecurrencesQuery,
  UpdateTaskRecurrenceInput,
} from '../schemas/task-recurrence.schemas.js';
import * as svc from '../services/task-recurrence.service.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return req.auth.userId;
}

type ProjectParams = { workspaceId: string; projectId: string };
type RecurrenceParams = ProjectParams & { recurrenceId: string };

export const taskRecurrenceController = {
  create: [
    validate({ params: recurrenceParamsSchema, body: createTaskRecurrenceSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ProjectParams>(req, 'params');
        const body = getValidated<CreateTaskRecurrenceInput>(req, 'body');
        const result = await svc.createTaskRecurrence(
          params.workspaceId,
          params.projectId,
          userId,
          body,
        );
        res.status(201).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  list: [
    validate({ params: recurrenceParamsSchema, query: listRecurrencesQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ProjectParams>(req, 'params');
        const query = getValidated<ListRecurrencesQuery>(req, 'query');
        const result = await svc.listTaskRecurrences(
          params.workspaceId,
          params.projectId,
          userId,
          query,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  get: [
    validate({ params: recurrenceItemParamsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<RecurrenceParams>(req, 'params');
        const result = await svc.getTaskRecurrence(
          params.workspaceId,
          params.projectId,
          params.recurrenceId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  update: [
    validate({ params: recurrenceItemParamsSchema, body: updateTaskRecurrenceSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<RecurrenceParams>(req, 'params');
        const body = getValidated<UpdateTaskRecurrenceInput>(req, 'body');
        const result = await svc.updateTaskRecurrence(
          params.workspaceId,
          params.projectId,
          params.recurrenceId,
          userId,
          body,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  pause: [
    validate({ params: recurrenceItemParamsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<RecurrenceParams>(req, 'params');
        const result = await svc.pauseTaskRecurrence(
          params.workspaceId,
          params.projectId,
          params.recurrenceId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  resume: [
    validate({ params: recurrenceItemParamsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<RecurrenceParams>(req, 'params');
        const result = await svc.resumeTaskRecurrence(
          params.workspaceId,
          params.projectId,
          params.recurrenceId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
  end: [
    validate({ params: recurrenceItemParamsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<RecurrenceParams>(req, 'params');
        const result = await svc.endTaskRecurrence(
          params.workspaceId,
          params.projectId,
          params.recurrenceId,
          userId,
        );
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],
};
