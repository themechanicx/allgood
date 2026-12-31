import type { RequestHandler } from 'express';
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
