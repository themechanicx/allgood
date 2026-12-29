import {
  deleteFcmTokenSchema,
  deletePushSubscriptionSchema,
  fcmTokenSchema,
  pushSubscriptionSchema,
  type FcmTokenInput,
  type PushSubscriptionInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import type { PushService } from './push.service.js';

export interface PushRouterDeps {
  redis?: Redis;
  requireAuth: RequestHandler;
  pushService: PushService;
}

export function createPushRouter({ redis, requireAuth, pushService }: PushRouterDeps): Router {
  const router = Router();
  const testPushLimit = rateLimit(redis, 'push:test', 5, 60, { scope: 'userOrIp' });

  router.get('/vapid-public-key', (_req, res) => {
    res.status(200).json({
      enabled: Boolean(pushService.publicKey),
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
      const [subscriptionCount, fcmTokenCount] = await Promise.all([
        pushService.getSubscriptionCount(req.userId),
        pushService.getFcmTokenCount(req.userId),
      ]);
      res.status(200).json({
        enabled: pushService.enabled,
        fcmEnabled: pushService.fcmEnabled,
        subscriptionCount,
        fcmTokenCount,
      });
    }),
  );

  router.post(
    '/test',
    requireAuth,
    testPushLimit,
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

  router.post(
    '/fcm-token',
    requireAuth,
    validate(fcmTokenSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const body = req.body as FcmTokenInput;
      await pushService.saveFcmToken(req.userId, body.token, body.platform);
      res.status(200).json({ ok: true });
    }),
  );

  router.delete(
    '/fcm-token',
    requireAuth,
    validate(deleteFcmTokenSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const { token } = req.body as { token: string };
      await pushService.removeFcmToken(req.userId, token);
      res.status(200).json({ ok: true });
    }),
  );

  return router;
}
