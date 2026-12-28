import {
  deletePushSubscriptionSchema,
  pushSubscriptionSchema,
  type PushSubscriptionInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import type { PushService } from './push.service.js';

export interface PushRouterDeps {
  requireAuth: RequestHandler;
  pushService: PushService;
}

export function createPushRouter({ requireAuth, pushService }: PushRouterDeps): Router {
  const router = Router();

  router.get('/vapid-public-key', (_req, res) => {
    res.status(200).json({
      enabled: pushService.enabled,
      publicKey: pushService.publicKey,
    });
  });

  router.get(
    '/status',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const subscriptionCount = await pushService.getSubscriptionCount(req.userId);
      res.status(200).json({
        enabled: pushService.enabled,
        subscriptionCount,
      });
    }),
  );

  router.post(
    '/test',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const result = await pushService.sendTestPush(req.userId);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/subscribe',
    requireAuth,
    validate(pushSubscriptionSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      await pushService.saveSubscription(req.userId, req.body as PushSubscriptionInput);
      res.status(200).json({ ok: true });
    }),
  );

  router.delete(
    '/subscribe',
    requireAuth,
    validate(deletePushSubscriptionSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const { endpoint } = req.body as { endpoint: string };
      await pushService.removeSubscription(req.userId, endpoint);
      res.status(200).json({ ok: true });
    }),
  );

  return router;
}
