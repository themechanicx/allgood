import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { errorHandler } from './lib/errors.js';
import { createLogger, httpLogSerializers } from './lib/logger.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createRequireAuth } from './modules/auth/requireAuth.js';
import { createTokenService } from './modules/auth/tokens.js';
import { createConversationRouter } from './modules/conversations/conversation.routes.js';
import {
  createConversationService,
  type ConversationService,
} from './modules/conversations/conversation.service.js';
import { createDemoRouter } from './modules/demo/demo.routes.js';
import { createDemoService } from './modules/demo/demo.service.js';
import { createMessageRouter } from './modules/messages/message.routes.js';
import { createMessageService, type MessageService } from './modules/messages/message.service.js';
import { createUserRouter } from './modules/users/user.routes.js';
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
  conversationService?: ConversationService;
  messageService?: MessageService;
  webOrigin?: string;
  logger?: Logger;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  isProd?: boolean;
  trustProxy?: number;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  const webOrigin = deps.webOrigin ?? 'http://localhost:3000';
  const isProd = deps.isProd ?? process.env.NODE_ENV === 'production';
  const trustProxy = deps.trustProxy ?? 0;
  if (!Number.isInteger(trustProxy) || trustProxy < 0) {
    throw new Error('trustProxy must be a non-negative integer hop count');
  }
  app.set('trust proxy', trustProxy === 0 ? false : trustProxy);
  const emitter = deps.emitter ?? createNoopEmitter();
  const presence = deps.presence ?? createNoopPresence();

  if (typeof deps.jwtAccessSecret !== 'string' || deps.jwtAccessSecret.trim().length === 0) {
    throw new Error('jwtAccessSecret is required and must be non-empty');
  }
  if (typeof deps.jwtRefreshSecret !== 'string' || deps.jwtRefreshSecret.trim().length === 0) {
    throw new Error('jwtRefreshSecret is required and must be non-empty');
  }

  const tokens = createTokenService({
    accessSecret: deps.jwtAccessSecret,
    refreshSecret: deps.jwtRefreshSecret,
    isProd,
  });
  const authService = createAuthService(tokens);
  const requireAuth = createRequireAuth(tokens.verifyAccess);
  const messageService = deps.messageService ?? createMessageService();
  const demoService = createDemoService({
    redis: deps.redis,
    tokens,
    messageService,
    webOrigin,
  });
  const conversationService =
    deps.conversationService ??
    createConversationService({
      messageService,
      emitter,
      presence,
    });

  app.locals.messageService = messageService;
  app.locals.conversationService = conversationService;

  const logger =
    deps.logger ??
    createLogger({
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
    });

  app.use(helmet());
  app.use(
    cors({
      origin: webOrigin,
      credentials: true,
    }),
  );
  app.use(
    pinoHttp({
      logger,
      wrapSerializers: false,
      serializers: httpLogSerializers,
    }),
  );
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

  app.use(
    '/api/demo',
    createDemoRouter({
      redis: deps.redis,
      demoService,
    }),
  );

  app.use('/api/users', createUserRouter({ requireAuth, presence }));
  app.use('/api/conversations', createConversationRouter({ requireAuth, conversationService }));
  app.use(
    '/api/conversations',
    createMessageRouter({ requireAuth, conversationService, messageService }),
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
