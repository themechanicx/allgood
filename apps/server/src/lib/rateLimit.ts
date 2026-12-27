import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from './errors.js';

export function rateLimit(
  redis: Redis,
  keyPrefix: string,
  points: number,
  durationSec: number,
): RequestHandler {
  return asyncHandler(async (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `rl:${keyPrefix}:${ip}`;

    const results = await redis.multi().incr(key).ttl(key).exec();
    if (!results) {
      throw new Error('Redis rate limit transaction returned null');
    }

    const [incrErr, rawCount] = results[0] ?? [];
    if (incrErr) throw incrErr;

    const [ttlErr, rawTtl] = results[1] ?? [];
    if (ttlErr) throw ttlErr;

    const count = Number(rawCount);
    const ttl = Number(rawTtl);

    if (count === 1 || ttl < 0) {
      await redis.expire(key, durationSec);
    }

    if (count > points) {
      const retryAfter = ttl > 0 ? ttl : durationSec;
      res.setHeader('Retry-After', String(retryAfter));
      next(new HttpError(429, 'RATE_LIMITED', 'Too many requests'));
      return;
    }

    next();
  });
}
