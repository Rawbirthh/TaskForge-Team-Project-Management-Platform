import type { NextFunction, Request, Response } from 'express';
import {
  addProjectMember,
  listProjectMembers,
  removeProjectMember,
  updateProjectMember,
} from '../services/project-membership.service.js';
import { validate, getValidated } from '../middleware/validate.js';
import { projectIdParamSchema } from '../schemas/project.schemas.js';
import {
  addProjectMemberSchema,
  projectMembersListQuerySchema,
  projectMembershipParamSchema,
  updateProjectMemberSchema,
} from '../schemas/project-membership.schemas.js';
import { AppError } from '../errors/app-error.js';
import { getRequestId } from '../lib/request-id.js';

function requireRequestAuth(req: Request): string {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return req.auth.userId;
}

export const projectMembershipController = {
  list: [
    validate({ params: projectIdParamSchema, query: projectMembersListQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof projectIdParamSchema.parse>>(req, 'params');
        const query = getValidated<ReturnType<typeof projectMembersListQuerySchema.parse>>(
          req,
          'query',
        );
        const result = await listProjectMembers(
          params.workspaceId,
          params.projectId,
          userId,
          query,
        );
        // service signature: (workspaceId, projectId, actorUserId, query) -> need reorder
        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    },
  ],

  add: [
    validate({ params: projectIdParamSchema, body: addProjectMemberSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof projectIdParamSchema.parse>>(req, 'params');
        const body = getValidated<ReturnType<typeof addProjectMemberSchema.parse>>(req, 'body');
        const member = await addProjectMember(params.workspaceId, params.projectId, userId, body, {
          requestId: getRequestId(req),
        });
        res.status(201).json({ data: { member } });
      } catch (error) {
        next(error);
      }
    },
  ],

  update: [
    validate({ params: projectMembershipParamSchema, body: updateProjectMemberSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof projectMembershipParamSchema.parse>>(
          req,
          'params',
        );
        const body = getValidated<ReturnType<typeof updateProjectMemberSchema.parse>>(req, 'body');
        const member = await updateProjectMember(
          params.workspaceId,
          params.projectId,
          params.membershipId,
          userId,
          body,
          { requestId: getRequestId(req) },
        );
        res.status(200).json({ data: { member } });
      } catch (error) {
        next(error);
      }
    },
  ],

  remove: [
    validate({ params: projectMembershipParamSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const userId = requireRequestAuth(req);
        const params = getValidated<ReturnType<typeof projectMembershipParamSchema.parse>>(
          req,
          'params',
        );
        await removeProjectMember(
          params.workspaceId,
          params.projectId,
          params.membershipId,
          userId,
          { requestId: getRequestId(req) },
        );
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  ],
};
