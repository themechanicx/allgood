import {
  createStorySchema,
  storyReactSchema,
  storyReplySchema,
  type CreateStoryInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import type { StoryService } from './story.service.js';

export function createStoryRouter({
  requireAuth,
  storyService,
}: {
  requireAuth: RequestHandler;
  storyService: StoryService;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;
      const album = typeof req.query.album === 'string' ? req.query.album : undefined;
      const groups = await storyService.listFeed(req.userId, { channelId, album });
      res.status(200).json(groups);
    }),
  );

  router.post(
    '/',
    validate(createStorySchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const story = await storyService.create(req.userId, req.body as CreateStoryInput);
      res.status(201).json(story);
    }),
  );

  router.post(
    '/:id/view',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const result = await storyService.markViewed(req.userId, req.params.id ?? '');
      res.status(200).json(result);
    }),
  );

  router.get(
    '/:id/viewers',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const viewers = await storyService.listViewers(req.userId, req.params.id ?? '');
      res.status(200).json(viewers);
    }),
  );

  router.post(
    '/:id/react',
    validate(storyReactSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const story = await storyService.toggleReaction(
        req.userId,
        req.params.id ?? '',
        (req.body as { emoji: string }).emoji,
      );
      res.status(200).json(story);
    }),
  );

  router.post(
    '/:id/reply',
    validate(storyReplySchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const result = await storyService.replyToStory(
        req.userId,
        req.params.id ?? '',
        (req.body as { text: string }).text,
      );
      res.status(201).json(result);
    }),
  );

  router.post(
    '/mute/:userId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      await storyService.muteAuthor(req.userId, req.params.userId ?? '');
      res.status(200).json({ ok: true });
    }),
  );

  router.delete(
    '/mute/:userId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      await storyService.unmuteAuthor(req.userId, req.params.userId ?? '');
      res.status(204).send();
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      await storyService.remove(req.userId, req.params.id ?? '');
      res.status(204).send();
    }),
  );

  return router;
}
