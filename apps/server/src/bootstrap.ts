import http from 'node:http';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { createApp } from './app.js';
import { loadConfig, type AppConfig } from './config.js';
import { connectDb as defaultConnectDb, disconnectDb as defaultDisconnectDb } from './db.js';
import { createLogger } from './lib/logger.js';
import { createTokenService } from './modules/auth/tokens.js';
import { createConversationService } from './modules/conversations/conversation.service.js';
import { createDemoBot, type DemoBot } from './modules/demo/bot.js';
import { runCleanup, scheduleCleanup } from './modules/demo/cleanup.js';
import { createMessageService } from './modules/messages/message.service.js';
import { createSocketEmitter } from './realtime/emitter.js';
import { registerRealtimeHandlers } from './realtime/handlers/index.js';
import { closeIO, createIO } from './realtime/io.js';
import { createPresenceService } from './realtime/presence.js';
import type { AppServer, RealtimeEmitter } from './realtime/types.js';
import {
  createRedisClient as defaultCreateRedisClient,
  disconnectRedis as defaultDisconnectRedis,
} from './redis.js';

export interface InMemoryResources {
  mongoUrl: string;
  redis: Redis;
  stopInMemoryMongo: () => Promise<void>;
}

export interface StartServerDeps {
  config?: AppConfig;
  logger?: Logger;
  createInMemoryResources?: () => Promise<InMemoryResources>;
  connectDb?: typeof defaultConnectDb;
  disconnectDb?: typeof defaultDisconnectDb;
  createRedisClient?: typeof defaultCreateRedisClient;
  disconnectRedis?: typeof defaultDisconnectRedis;
}

export async function listenHttpServer(
  httpServer: http.Server,
  port: number,
  host?: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };

    httpServer.once('error', onError);
    httpServer.once('listening', onListening);

    if (host !== undefined) {
      httpServer.listen(port, host);
    } else {
      httpServer.listen(port);
    }
  });
}

async function defaultCreateInMemoryResources(): Promise<InMemoryResources> {
  const [{ MongoMemoryServer }, { default: RedisMock }] = await Promise.all([
    import('mongodb-memory-server'),
    import('ioredis-mock'),
  ]);
  const mongoServer = await MongoMemoryServer.create();
  return {
    mongoUrl: mongoServer.getUri(),
    redis: new RedisMock(),
    stopInMemoryMongo: async () => {
      await mongoServer.stop();
    },
  };
}

export async function startServer(deps: StartServerDeps = {}): Promise<{
  httpServer: http.Server;
  shutdown: (signal: string) => Promise<void>;
}> {
  const logger = deps.logger ?? createLogger({ level: 'info' });
  const config = deps.config ?? loadConfig();
  const connectDb = deps.connectDb ?? defaultConnectDb;
  const disconnectDb = deps.disconnectDb ?? defaultDisconnectDb;
  const createRedisClient = deps.createRedisClient ?? defaultCreateRedisClient;
  const disconnectRedis = deps.disconnectRedis ?? defaultDisconnectRedis;
  const createInMemoryResources = deps.createInMemoryResources ?? defaultCreateInMemoryResources;

  let mongoUrl: string;
  let redis: Redis;
  let pubClient: Redis | undefined;
  let subClient: Redis | undefined;
  let stopInMemoryMongo: (() => Promise<void>) | null = null;

  if (config.USE_IN_MEMORY_DB) {
    logger.warn('Starting with USE_IN_MEMORY_DB=true (non-production local mode)');
    const inMem = await createInMemoryResources();
    mongoUrl = inMem.mongoUrl;
    redis = inMem.redis;
    stopInMemoryMongo = inMem.stopInMemoryMongo;
  } else {
    mongoUrl = config.MONGO_URL!;
    redis = createRedisClient(config.REDIS_URL!);
    pubClient = redis.duplicate();
    subClient = redis.duplicate();
    pubClient.on('error', (err) => {
      logger.error({ err }, 'Redis pub client error');
    });
    subClient.on('error', (err) => {
      logger.error({ err }, 'Redis sub client error');
    });
  }

  const cleanupResources = async () => {
    const results = await Promise.allSettled([
      pubClient ? disconnectRedis(pubClient) : Promise.resolve(),
      subClient ? disconnectRedis(subClient) : Promise.resolve(),
      disconnectRedis(redis),
      disconnectDb(),
      stopInMemoryMongo ? stopInMemoryMongo() : Promise.resolve(),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        logger.error({ err: result.reason }, 'Error cleaning up resources');
      }
    }
  };

  let httpServer: http.Server;
  let io: AppServer | undefined;
  let bot: DemoBot | undefined;
  let stopCleanup: (() => void) | undefined;
  try {
    await connectDb(mongoUrl);
    logger.info('Connected to MongoDB');

    const isProd = config.NODE_ENV === 'production';
    const presence = createPresenceService(redis);
    const messageService = createMessageService();
    const tokenService = createTokenService({
      accessSecret: config.JWT_ACCESS_SECRET,
      refreshSecret: config.JWT_REFRESH_SECRET,
      isProd,
    });

    let socketEmitter: RealtimeEmitter | null = null;
    const emitter: RealtimeEmitter = {
      toUser(userId, event, ...args) {
        socketEmitter?.toUser(userId, event, ...args);
      },
      toConversation(conversationId, event, ...args) {
        socketEmitter?.toConversation(conversationId, event, ...args);
      },
      async joinConversation(userIds, conversationId) {
        await socketEmitter?.joinConversation(userIds, conversationId);
      },
      async leaveConversation(userId, conversationId) {
        await socketEmitter?.leaveConversation(userId, conversationId);
      },
    };

    const conversationService = createConversationService({
      messageService,
      emitter,
      presence,
    });

    bot = createDemoBot({
      emitter,
      messageService,
      enabled: config.DEMO_BOT_ENABLED,
      logger,
    });

    const app = createApp({
      redis,
      emitter,
      presence,
      conversationService,
      messageService,
      webOrigin: config.WEB_ORIGIN,
      logger,
      jwtAccessSecret: config.JWT_ACCESS_SECRET,
      jwtRefreshSecret: config.JWT_REFRESH_SECRET,
      isProd,
      trustProxy: config.TRUST_PROXY,
    });

    httpServer = http.createServer(app);
    io = createIO(httpServer, {
      redis,
      tokenService,
      presence,
      conversationService,
      pubClient,
      subClient,
      webOrigin: config.WEB_ORIGIN,
      logger,
      registerHandlers: registerRealtimeHandlers({
        redis,
        messageService,
        logger,
        onMessage: bot.onMessage,
      }),
    });
    socketEmitter = createSocketEmitter(io);

    await listenHttpServer(httpServer, config.PORT);
    void runCleanup()
      .then((result) => {
        if (
          result.usersDeleted > 0 ||
          result.conversationsDeleted > 0 ||
          result.messagesDeleted > 0
        ) {
          logger.info(result, 'Initial demo cleanup completed');
        }
      })
      .catch((err: unknown) => {
        logger.error({ err }, 'Initial demo cleanup failed');
      });
    stopCleanup = scheduleCleanup({ logger });
    logger.info({ port: config.PORT, env: config.NODE_ENV }, 'Relay server listening');
  } catch (err) {
    bot?.stop();
    stopCleanup?.();
    if (io) {
      await closeIO(io).catch((closeErr: unknown) => {
        logger.error({ err: closeErr }, 'Error closing Socket.IO after startup failure');
      });
    }
    await cleanupResources();
    throw err;
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down server');

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    try {
      bot?.stop();
      stopCleanup?.();
      if (io) {
        await closeIO(io);
      } else {
        await new Promise<void>((resolve, reject) => {
          httpServer.close((err) => (err ? reject(err) : resolve()));
        });
      }
      await cleanupResources();
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  return { httpServer, shutdown };
}
