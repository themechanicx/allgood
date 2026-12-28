import { createReportSchema, type CreateReportInput } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import { parseObjectId } from '../messages/message.service.js';
import { Report } from './report.model.js';

export interface SafetyRouterDeps {
  redis: Redis;
  requireAuth: RequestHandler;
}

export function createSafetyRouter({ redis, requireAuth }: SafetyRouterDeps): Router {
  const router = Router();
  const reportLimit = rateLimit(redis, 'reports', 10, 60);

  router.use(requireAuth);

  router.post(
    '/',
    reportLimit,
    validate(createReportSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const reporterId = parseObjectId(req.userId, 'user ID');
      const input = req.body as CreateReportInput;
      const doc = await Report.create({
        reporterId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.details ?? '',
        status: 'open',
      });
      res.status(201).json(doc.toDTO());
    }),
  );

  router.get(
    '/mine',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const reporterId = parseObjectId(req.userId, 'user ID');
      const docs = await Report.find({ reporterId }).sort({ createdAt: -1 }).limit(50).exec();
      res.status(200).json(docs.map((d) => d.toDTO()));
    }),
  );

  return router;
}
