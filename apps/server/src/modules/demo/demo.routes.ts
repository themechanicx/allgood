import { demoJoinSchema, type DemoJoinInput } from '@chat/shared';
import { Router } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import type { DemoService } from './demo.service.js';

export interface DemoRouterDeps {
  redis: Redis;
  demoService: DemoService;
}

export function createDemoRouter({ redis, demoService }: DemoRouterDeps): Router {
  const router = Router();
  const demoLimit = rateLimit(redis, 'demo', 5, 3600);

  router.post(
    '/',
    demoLimit,
    asyncHandler(async (_req, res) => {
      const result = await demoService.startDemo(res);
      res.status(201).json(result);
    }),
  );

  router.post(
    '/join',
    validate(demoJoinSchema),
    asyncHandler(async (req, res) => {
      const result = await demoService.joinDemo(res, req.body as DemoJoinInput);
      res.status(200).json(result);
    }),
  );

  return router;
}
