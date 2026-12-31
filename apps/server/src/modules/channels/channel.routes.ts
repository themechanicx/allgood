import {
  channelCommentSchema,
  createChannelPostSchema,
  createChannelSchema,
  storyReactSchema,
  updateChannelSchema,
  type CreateChannelInput,
  type CreateChannelPostInput,
  type UpdateChannelInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import type { ChannelService } from './channel.service.js';

const voteSchema = z.object({ optionId: z.string().trim().min(1) });
const liveSchema = z.object({ active: z.boolean() });

export function createChannelRouter({
  requireAuth,
  channelService,
}: {
  requireAuth: RequestHandler;
  channelService: ChannelService;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const scope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      res.status(200).json(await channelService.list(req.userId, { q, scope, category }));
    }),
  );

  router.post(
    '/',
    validate(createChannelSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(201).json(await channelService.create(req.userId, req.body as CreateChannelInput));
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.getById(req.userId, req.params.id ?? ''));
    }),
  );

  router.patch(
    '/:id',
    validate(updateChannelSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.update(req.userId, req.params.id ?? '', req.body as UpdateChannelInput));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      await channelService.remove(req.userId, req.params.id ?? '');
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/follow',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.setFollowing(req.userId, req.params.id ?? '', true));
    }),
  );

  router.delete(
    '/:id/follow',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.setFollowing(req.userId, req.params.id ?? '', false));
    }),
  );

  router.get(
    '/:id/posts',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.listPosts(req.userId, req.params.id ?? ''));
    }),
  );

  router.post(
    '/:id/posts',
    validate(createChannelPostSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(201).json(await channelService.createPost(req.userId, req.params.id ?? '', req.body as CreateChannelPostInput));
    }),
  );

  router.delete(
    '/:id/posts/:postId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      await channelService.deletePost(req.userId, req.params.id ?? '', req.params.postId ?? '');
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/posts/:postId/view',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.markPostViewed(req.userId, req.params.id ?? '', req.params.postId ?? ''));
    }),
  );

  router.post(
    '/:id/posts/:postId/react',
    validate(storyReactSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(
        await channelService.togglePostReaction(
          req.userId,
          req.params.id ?? '',
          req.params.postId ?? '',
          (req.body as { emoji: string }).emoji,
        ),
      );
    }),
  );

  router.post(
    '/:id/posts/:postId/vote',
    validate(voteSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(
        await channelService.votePostPoll(
          req.userId,
          req.params.id ?? '',
          req.params.postId ?? '',
          (req.body as { optionId: string }).optionId,
        ),
      );
    }),
  );

  router.get(
    '/:id/posts/:postId/comments',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.listComments(req.userId, req.params.id ?? '', req.params.postId ?? ''));
    }),
  );

  router.post(
    '/:id/posts/:postId/comments',
    validate(channelCommentSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(201).json(
        await channelService.addComment(
          req.userId,
          req.params.id ?? '',
          req.params.postId ?? '',
          (req.body as { text: string }).text,
        ),
      );
    }),
  );

  router.get(
    '/:id/analytics',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await channelService.getAnalytics(req.userId, req.params.id ?? ''));
    }),
  );

  router.post(
    '/:id/live',
    validate(liveSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(
        await channelService.toggleLiveBroadcast(
          req.userId,
          req.params.id ?? '',
          (req.body as { active: boolean }).active,
        ),
      );
    }),
  );

  return router;
}
