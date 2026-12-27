import 'dotenv/config';
import http from 'node:http';
import type { Redis } from 'ioredis';
import pino from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { createRedisClient, disconnectRedis } from './redis.js';

const logger = pino({ level: 'info' });

async function main(): Promise<void> {
  const config = loadConfig();

  let mongoUrl: string;
  let redis: Redis;
  let stopInMemoryMongo: (() => Promise<void>) | null = null;

  if (config.USE_IN_MEMORY_DB) {
    logger.warn('Starting with USE_IN_MEMORY_DB=true (non-production local mode)');
    const [{ MongoMemoryServer }, { default: RedisMock }] = await Promise.all([
      import('mongodb-memory-server'),
      import('ioredis-mock'),
    ]);
    const mongoServer = await MongoMemoryServer.create();
    mongoUrl = mongoServer.getUri();
    stopInMemoryMongo = async () => {
      await mongoServer.stop();
    };
    redis = new RedisMock();
  } else {
    mongoUrl = config.MONGO_URL!;
    redis = createRedisClient(config.REDIS_URL!);
  }

  await connectDb(mongoUrl);
  logger.info('Connected to MongoDB');

  const app = createApp({
    redis,
    webOrigin: config.WEB_ORIGIN,
  });

  // Task 5 attaches Socket.IO to this httpServer.
  const httpServer = http.createServer(app);

  await new Promise<void>((resolve) => {
    httpServer.listen(config.PORT, () => {
      logger.info({ port: config.PORT, env: config.NODE_ENV }, 'Relay server listening');
      resolve();
    });
  });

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
      await disconnectRedis(redis);
      await disconnectDb();
      if (stopInMemoryMongo) {
        await stopInMemoryMongo();
      }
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
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
