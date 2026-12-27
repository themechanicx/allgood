import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import pino, { type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { errorHandler } from './lib/errors.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createRequireAuth } from './modules/auth/requireAuth.js';
import { createTokenService } from './modules/auth/tokens.js';
import {
  createNoopEmitter,
  createNoopPresence,
  type PresenceService,
  type RealtimeEmitter,
} from './realtime/types.js';

export interface AppDeps {
  redis: Redis;
  emitter?: RealtimeEmitter;
  presence?: PresenceService;
  webOrigin?: string;
  logger?: Logger;
  jwtAccessSecret?: string;
  jwtRefreshSecret?: string;
  isProd?: boolean;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  const webOrigin = deps.webOrigin ?? 'http://localhost:3000';
  const isProd = deps.isProd ?? process.env.NODE_ENV === 'production';
  const _emitter = deps.emitter ?? createNoopEmitter();
  const _presence = deps.presence ?? createNoopPresence();

  const accessSecret = deps.jwtAccessSecret ?? process.env.JWT_ACCESS_SECRET;
  const refreshSecret = deps.jwtRefreshSecret ?? process.env.JWT_REFRESH_SECRET;
  if (isProd && (!accessSecret || !refreshSecret)) {
    throw new Error('jwtAccessSecret and jwtRefreshSecret are required in production');
  }

  const tokens = createTokenService({
    accessSecret: accessSecret ?? 'dev-only-access-secret-not-for-prod',
    refreshSecret: refreshSecret ?? 'dev-only-refresh-secret-not-for-prod',
    isProd,
  });
  const authService = createAuthService(tokens);
  const requireAuth = createRequireAuth(tokens.verifyAccess);

  const logger =
    deps.logger ??
    pino({
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
    });

  app.use(helmet());
  app.use(
    cors({
      origin: webOrigin,
      credentials: true,
    }),
  );
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      redis: deps.redis,
      authService,
      requireAuth,
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
