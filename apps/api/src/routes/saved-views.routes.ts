import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { savedViewController } from '../controllers/saved-view.controller.js';

export const savedViewsRouter = Router({ mergeParams: true });

savedViewsRouter.get('/', requireAuth, ...savedViewController.list);
savedViewsRouter.post('/', requireAuth, ...savedViewController.create);
savedViewsRouter.post('/reorder', requireAuth, ...savedViewController.reorder);
savedViewsRouter.get('/:viewId', requireAuth, ...savedViewController.get);
savedViewsRouter.patch('/:viewId', requireAuth, ...savedViewController.update);
savedViewsRouter.post('/:viewId/duplicate', requireAuth, ...savedViewController.duplicate);
savedViewsRouter.delete('/:viewId', requireAuth, ...savedViewController.delete);
