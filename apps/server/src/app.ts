import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import pino, { type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { errorHandler } from './lib/errors.js';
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
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  const webOrigin = deps.webOrigin ?? 'http://localhost:3000';
  const _emitter = deps.emitter ?? createNoopEmitter();
  const _presence = deps.presence ?? createNoopPresence();
  const _redis = deps.redis;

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
