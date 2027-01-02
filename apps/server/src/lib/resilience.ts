import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { HttpError } from './errors.js';

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  now?: () => number;
}

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private state: CircuitState = 'closed';
  private failures = 0;
  private openedAt = 0;

  constructor(name: string, options: CircuitBreakerOptions = {}) {
    this.name = name;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.now = options.now ?? (() => Date.now());
  }

  getState(): CircuitState {
    if (this.state === 'open' && this.now() - this.openedAt >= this.cooldownMs) {
      this.state = 'half-open';
    }
    return this.state;
  }

  canExecute(): boolean {
    const current = this.getState();
    return current === 'closed' || current === 'half-open';
  }

  recordSuccess(): void {
    this.failures = 0;
    this.state = 'closed';
    this.openedAt = 0;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.state === 'half-open' || this.failures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = this.now();
    }
  }

  async exec<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.canExecute()) {
      throw new HttpError(
        503,
        'UPSTREAM_CIRCUIT_OPEN',
        `Upstream service "${this.name}" is temporarily unavailable. Please try again shortly.`,
      );
    }
    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure();
      throw err;
    }
  }
}

export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (err: unknown) => boolean;
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 200;
  const maxDelayMs = options.maxDelayMs ?? 2000;
  const shouldRetry = options.shouldRetry ?? (() => true);

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= retries || !shouldRetry(err)) {
        throw err;
      }
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

export type FeatureFlagName = 'ai' | 'uploads' | 'calls' | 'signups' | 'maintenance';

function isTruthyEnv(raw: string | undefined): boolean {
  if (!raw) return false;
  const norm = raw.trim().toLowerCase();
  return norm === 'true' || norm === '1' || norm === 'yes' || norm === 'on';
}

export function getFeatureFlags(): Record<FeatureFlagName, boolean> {
  return {
    ai: !isTruthyEnv(process.env.KILL_SWITCH_AI),
    uploads: !isTruthyEnv(process.env.KILL_SWITCH_UPLOADS),
    calls: !isTruthyEnv(process.env.KILL_SWITCH_CALLS),
    signups: !isTruthyEnv(process.env.KILL_SWITCH_SIGNUPS),
    maintenance: isTruthyEnv(process.env.MAINTENANCE_MODE),
  };
}

export function requireFeatureEnabled(flag: FeatureFlagName): RequestHandler {
  return (_req, res, next) => {
    const flags = getFeatureFlags();
    if (flags.maintenance && flag !== 'maintenance') {
      res.setHeader('Retry-After', '60');
      res.status(503).json({
        error: {
          code: 'FEATURE_DISABLED',
          message: 'allgood? is temporarily in maintenance mode. Please retry shortly.',
        },
      });
      return;
    }
    if (!flags[flag]) {
      res.setHeader('Retry-After', '60');
      res.status(503).json({
        error: {
          code: 'FEATURE_DISABLED',
          message: `The "${flag}" feature is temporarily disabled by operator controls.`,
        },
      });
      return;
    }
    next();
  };
}

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export async function acquireRedisLease(
  redis: Redis | undefined,
  key: string,
  ttlMs: number,
  ownerToken: string = crypto.randomUUID(),
): Promise<boolean> {
  if (!redis) return true;
  try {
    const res = await redis.set(key, ownerToken, 'PX', ttlMs, 'NX');
    return res === 'OK';
  } catch {
    return false;
  }
}

export async function withRedisLock<T>(
  redis: Redis | undefined,
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
  options?: { waitMs?: number; retryDelayMs?: number },
): Promise<T> {
  if (!redis) return fn();
  const token = crypto.randomUUID();
  const deadline = Date.now() + (options?.waitMs ?? 2000);
  const baseRetry = options?.retryDelayMs ?? 25;
  let acquired = false;

  while (Date.now() <= deadline) {
    const res = await redis.set(key, token, 'PX', ttlMs, 'NX');
    if (res === 'OK') {
      acquired = true;
      break;
    }
    const jitter = Math.floor(Math.random() * baseRetry);
    await new Promise((resolve) => setTimeout(resolve, baseRetry + jitter));
  }

  if (!acquired) {
    throw new HttpError(503, 'LOCK_CONTENTION', 'Resource is busy; please retry shortly');
  }

  try {
    return await fn();
  } finally {
    try {
      if (typeof redis.eval === 'function') {
        await redis.eval(RELEASE_LOCK_LUA, 1, key, token);
      } else {
        const cur = await redis.get(key);
        if (cur === token) await redis.del(key);
      }
    } catch {
      // Lock expires automatically via TTL on transient Redis errors.
    }
  }
}
