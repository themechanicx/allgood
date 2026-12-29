import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { errorHandler } from './lib/errors.js';
import { createLogger, httpLogSerializers } from './lib/logger.js';
import { rateLimit } from './lib/rateLimit.js';
import { createStorageService, type StorageService } from './lib/storage.js';
import { createAiRouter } from './modules/ai/ai.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createAttachOptionalUserId, createRequireAuth } from './modules/auth/requireAuth.js';
import { createTokenService } from './modules/auth/tokens.js';
import {
  createBotManagementRouter,
  createExternalBotApiRouter,
} from './modules/bots/bot.routes.js';
import { createBotService } from './modules/bots/bot.service.js';
import { createBroadcastRouter } from './modules/broadcasts/broadcast.routes.js';
import { createBusinessRouter } from './modules/business/business.routes.js';
import { createCallRouter } from './modules/calls/call.routes.js';
import { createCallService, type CallService } from './modules/calls/call.service.js';
import { createIceService, type IceService } from './modules/calls/ice.service.js';
import { createChannelRouter } from './modules/channels/channel.routes.js';
import { createChannelService } from './modules/channels/channel.service.js';
import { createCommunityRouter } from './modules/communities/community.routes.js';
import { createCommunityService } from './modules/communities/community.service.js';
import { createConversationRouter } from './modules/conversations/conversation.routes.js';
import {
  createConversationService,
  type ConversationService,
} from './modules/conversations/conversation.service.js';
import { createDemoRouter } from './modules/demo/demo.routes.js';
import { createDemoService } from './modules/demo/demo.service.js';
import { openApiSpec } from './modules/docs/openapi.js';
import { createKeyRouter } from './modules/keys/key.routes.js';
import { createLinkPreviewRouter } from './modules/links/linkPreview.routes.js';
import { createMiniAppRouter } from './modules/miniapps/miniApp.routes.js';
import { createMessageRouter } from './modules/messages/message.routes.js';
import { createMessageService, type MessageService } from './modules/messages/message.service.js';
import { createPushRouter } from './modules/push/push.routes.js';
import { createPushService, type PushService } from './modules/push/push.service.js';
import { createRoomRouter } from './modules/rooms/room.routes.js';
import { createRoomService } from './modules/rooms/room.service.js';
import { createSafetyRouter } from './modules/safety/safety.routes.js';
import { createStoryRouter } from './modules/stories/story.routes.js';
import { createStoryService } from './modules/stories/story.service.js';
import { createUploadRouter } from './modules/uploads/upload.routes.js';
import { createContactsRouter } from './modules/users/contacts.routes.js';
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
  storage?: StorageService;
  iceService?: IceService;
  callService?: CallService;
  pushService?: PushService;
  conversationService?: ConversationService;
  messageService?: MessageService;
  webOrigin?: string;
  googleClientId?: string;
  fetchFn?: typeof fetch;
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

  const logger =
    deps.logger ??
    createLogger({
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
    });

  const storage =
    deps.storage ??
    createStorageService({
      signingSecret: deps.jwtRefreshSecret,
    });
  const iceService = deps.iceService ?? createIceService({ logger });
  const pushService = deps.pushService ?? createPushService({ logger });

  const tokens = createTokenService({
    accessSecret: deps.jwtAccessSecret,
    refreshSecret: deps.jwtRefreshSecret,
    isProd,
  });
  const messageService =
    deps.messageService ?? createMessageService({ storage, emitter, pushService });
  const conversationService =
    deps.conversationService ??
    createConversationService({
      messageService,
      emitter,
      presence,
      storage,
    });
  const authService = createAuthService(tokens, storage, {
    googleClientId: deps.googleClientId,
    conversationService,
    emitter,
    fetchFn: deps.fetchFn,
    redis: deps.redis,
  });
  const requireAuth = createRequireAuth(tokens.verifyAccess);
  const demoService = createDemoService({
    redis: deps.redis,
    tokens,
    messageService,
    webOrigin,
  });
  const callService =
    deps.callService ??
    createCallService({
      emitter,
      messageService,
      storage,
    });
  const roomService = createRoomService({
    tokens,
    conversationService,
    messageService,
    emitter,
    webOrigin,
  });
  const storyService = createStoryService({
    storage,
    conversationService,
    messageService,
    emitter,
  });
  const channelService = createChannelService({ storage });
  const communityService = createCommunityService({
    conversationService,
    messageService,
    emitter,
    storage,
  });
  const botService = createBotService({
    conversationService,
    messageService,
    emitter,
  });

  app.locals.messageService = messageService;
  app.locals.conversationService = conversationService;
  app.locals.storage = storage;
  app.locals.callService = callService;
  app.locals.pushService = pushService;

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: webOrigin,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(
    pinoHttp({
      logger,
      wrapSerializers: false,
      serializers: httpLogSerializers,
    }),
  );
  // Mount binary local-upload route before express.json so raw PUT bodies stay intact.
  app.use(
    '/api/uploads',
    createUploadRouter({
      redis: deps.redis,
      requireAuth,
      storage,
    }),
  );
  app.use('/api/users/me/backup/restore', express.json({ limit: '5mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', createAttachOptionalUserId(tokens.verifyAccess));
  app.use(
    '/api',
    rateLimit(deps.redis, 'api:global', 300, 60, {
      scope: 'userOrIp',
      skip: (req) => req.path === '/health',
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get('/api/docs', (_req, res) => {
    res.status(200).json(openApiSpec);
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

  app.use(
    '/api/rooms',
    createRoomRouter({
      redis: deps.redis,
      tokens,
      roomService,
    }),
  );

  app.use(
    '/api/calls',
    createCallRouter({
      redis: deps.redis,
      requireAuth,
      iceService,
      callService,
      conversationService,
      storage,
      pushSigningSecret: deps.jwtRefreshSecret,
    }),
  );

  app.use(
    '/api/push',
    createPushRouter({
      redis: deps.redis,
      requireAuth,
      pushService,
    }),
  );

  app.use(
    '/api/keys',
    createKeyRouter({
      requireAuth,
      conversationService,
    }),
  );

  app.use(
    '/api/reports',
    createSafetyRouter({
      redis: deps.redis,
      requireAuth,
      emitter,
      pushService,
      conversationService,
      messageService,
    }),
  );

  app.use(
    '/api/safety',
    createSafetyRouter({
      redis: deps.redis,
      requireAuth,
      emitter,
      pushService,
      conversationService,
      messageService,
    }),
  );

  app.use(
    '/api/contacts',
    createContactsRouter({
      redis: deps.redis,
      requireAuth,
      presence,
      storage,
      webOrigin,
    }),
  );

  app.use(
    '/api/broadcasts',
    createBroadcastRouter({
      redis: deps.redis,
      requireAuth,
      conversationService,
      messageService,
      emitter,
      storage,
    }),
  );

  const gifSearchLimit = rateLimit(deps.redis, 'gifs:search', 30, 60, { scope: 'userOrIp' });
  app.get('/api/gifs/search', requireAuth, gifSearchLimit, (req, res) => {
    void (async () => {
      const apiKey = (process.env.TENOR_API_KEY ?? '').trim();
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
      if (!apiKey) {
        res.status(200).json({ configured: false, items: [] });
        return;
      }
      try {
        const url = `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(q || 'happy')}&key=${encodeURIComponent(apiKey)}&limit=16&media_filter=gif`;
        const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!resp.ok) {
          res.status(200).json({ configured: true, items: [] });
          return;
        }
        const json = (await resp.json()) as {
          results?: Array<{
            id: string;
            content_description?: string;
            media_formats?: { gif?: { url?: string } };
          }>;
        };
        const items = (json.results ?? [])
          .map((r) => ({
            id: r.id,
            title: r.content_description || 'GIF',
            url: r.media_formats?.gif?.url ?? '',
          }))
          .filter((x) => x.url.startsWith('https://'));
        res.status(200).json({ configured: true, items });
      } catch {
        res.status(200).json({ configured: true, items: [] });
      }
    })();
  });

  app.use(
    '/api/stories',
    createStoryRouter({
      requireAuth,
      storyService,
    }),
  );

  app.use(
    '/api/channels',
    createChannelRouter({
      requireAuth,
      channelService,
    }),
  );

  app.use(
    '/api/communities',
    createCommunityRouter({
      requireAuth,
      communityService,
    }),
  );

  app.use(
    '/api/bots',
    createBotManagementRouter({
      requireAuth,
      botService,
    }),
  );

  app.use(
    '/api/bot/v1',
    createExternalBotApiRouter({
      redis: deps.redis,
      botService,
    }),
  );

  app.use(
    '/api/miniapps',
    createMiniAppRouter({
      requireAuth,
      signingSecret: deps.jwtRefreshSecret,
    }),
  );

  app.use(
    '/api/business',
    createBusinessRouter({
      requireAuth,
      conversationService,
      messageService,
      emitter,
    }),
  );

  app.use('/api/ai', createAiRouter({ requireAuth, redis: deps.redis, fetchFn: deps.fetchFn }));
  app.use('/api/link-preview', createLinkPreviewRouter({ requireAuth, redis: deps.redis }));

  app.use(
    '/api/users',
    createUserRouter({
      redis: deps.redis,
      requireAuth,
      presence,
      storage,
      emitter,
      conversationService,
      messageService,
    }),
  );
  app.use(
    '/api/conversations',
    createConversationRouter({ requireAuth, conversationService, messageService }),
  );
  app.use(
    '/api/conversations',
    createMessageRouter({
      redis: deps.redis,
      requireAuth,
      conversationService,
      messageService,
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
