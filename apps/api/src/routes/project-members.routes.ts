import { Router } from 'express';
import { projectMembershipController } from '../controllers/project-membership.controller.js';
import { requireAuth } from '../middleware/auth.js';

export const projectMembersRouter = Router({ mergeParams: true });

projectMembersRouter.get('/', requireAuth, ...projectMembershipController.list);
projectMembersRouter.post('/', requireAuth, ...projectMembershipController.add);
projectMembersRouter.patch('/:membershipId', requireAuth, ...projectMembershipController.update);
projectMembersRouter.delete('/:membershipId', requireAuth, ...projectMembershipController.remove);
