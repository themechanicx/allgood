import {
  createCommunitySchema,
  createTopicSchema,
  type CreateCommunityInput,
  type CreateTopicInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import type { CommunityService } from './community.service.js';

export function createCommunityRouter({
  requireAuth,
  communityService,
}: {
  requireAuth: RequestHandler;
  communityService: CommunityService;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      res.status(200).json(await communityService.list(req.userId, q));
    }),
  );

  router.post(
    '/',
    validate(createCommunitySchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(201).json(await communityService.create(req.userId, req.body as CreateCommunityInput));
    }),
  );

  router.post(
    '/join/:inviteCode',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await communityService.joinByInviteCode(req.userId, req.params.inviteCode ?? ''));
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await communityService.getById(req.userId, req.params.id ?? ''));
    }),
  );

  router.post(
    '/:id/join',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await communityService.joinPublic(req.userId, req.params.id ?? ''));
    }),
  );

  router.post(
    '/:id/topics',
    validate(createTopicSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(201).json(await communityService.createTopic(req.userId, req.params.id ?? '', req.body as CreateTopicInput));
    }),
  );

  router.post(
    '/:id/approve/:userId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await communityService.approveMember(req.userId, req.params.id ?? '', req.params.userId ?? ''));
    }),
  );

  router.delete(
    '/:id/approve/:userId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await communityService.rejectMember(req.userId, req.params.id ?? '', req.params.userId ?? ''));
    }),
  );

  return router;
}
