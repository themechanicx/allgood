import { Redis } from 'ioredis';

export function createRedisClient(redisUrl: string): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    connectTimeout: 10_000,
    keepAlive: 30_000,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 200, 5_000),
  });

  client.on('error', (err) => {
    console.error('[redis] connection error:', err.message);
  });

  return client;
}

export async function disconnectRedis(redis: Redis): Promise<void> {
  if (redis.status === 'end') {
    return;
  }

  try {
    await redis.quit();
  } catch {
    redis.disconnect();
  }
}
