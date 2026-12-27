import http from 'node:http';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { createApp } from './app.js';
import { loadConfig, type AppConfig } from './config.js';
import { connectDb as defaultConnectDb, disconnectDb as defaultDisconnectDb } from './db.js';
import { createLogger } from './lib/logger.js';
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
  }

  const cleanupResources = async () => {
    const results = await Promise.allSettled([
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
  try {
    await connectDb(mongoUrl);
    logger.info('Connected to MongoDB');

    const app = createApp({
      redis,
      webOrigin: config.WEB_ORIGIN,
      logger,
      jwtAccessSecret: config.JWT_ACCESS_SECRET,
      jwtRefreshSecret: config.JWT_REFRESH_SECRET,
      isProd: config.NODE_ENV === 'production',
    });

    // Task 5 attaches Socket.IO to this httpServer.
    httpServer = http.createServer(app);
    await listenHttpServer(httpServer, config.PORT);
    logger.info({ port: config.PORT, env: config.NODE_ENV }, 'Relay server listening');
  } catch (err) {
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
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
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
