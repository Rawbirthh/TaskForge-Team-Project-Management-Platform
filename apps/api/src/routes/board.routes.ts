import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { boardController } from '../controllers/board.controller.js';

export const boardRouter = Router({ mergeParams: true });

boardRouter.get('/', requireAuth, ...boardController.get);
