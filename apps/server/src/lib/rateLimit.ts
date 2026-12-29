import type { Request, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from './errors.js';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

export interface RateLimitOptions {
  scope?: 'ip' | 'userOrIp';
  skip?: (req: Request) => boolean;
}

export async function consumeRateLimit(
  redis: Redis,
  key: string,
  points: number,
  durationSec: number,
): Promise<RateLimitResult> {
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

  const retryAfterSec = ttl > 0 ? ttl : durationSec;
  return {
    allowed: count <= points,
    count,
    retryAfterSec,
  };
}

export function rateLimit(
  redis: Redis | undefined,
  keyPrefix: string,
  points: number,
  durationSec: number,
  options?: RateLimitOptions,
): RequestHandler {
  if (!redis) {
    return (_req, _res, next) => next();
  }
  const scope = options?.scope ?? 'ip';
  return asyncHandler(async (req, res, next) => {
    if (options?.skip?.(req)) {
      next();
      return;
    }

    const actorId = req.userId ?? req.rateLimitUserId;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key =
      scope === 'userOrIp' && actorId
        ? `rl:${keyPrefix}:u:${actorId}`
        : `rl:${keyPrefix}:ip:${ip}`;
    const result = await consumeRateLimit(redis, key, points, durationSec);

    res.setHeader('X-RateLimit-Limit', String(points));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, points - result.count)));
    res.setHeader('X-RateLimit-Reset', String(result.retryAfterSec));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      next(new HttpError(429, 'RATE_LIMITED', 'Too many requests'));
      return;
    }

    next();
  });
}
