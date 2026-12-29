import type { Redis } from 'ioredis';
import RedisMock from 'ioredis-mock';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { createApp } from '../src/app.js';
import {
  createNoopEmitter,
  createNoopPresence,
  type PresenceService,
  type RealtimeEmitter,
} from '../src/realtime/types.js';

let mongoServer: MongoMemoryServer | null = null;
let sharedRedis: Redis | null = null;

export async function setupTestEnv(): Promise<void> {
  if (!mongoServer) {
    mongoServer = await MongoMemoryServer.create({
      instance: {
        launchTimeout: 30_000,
      },
    });
    await mongoose.connect(mongoServer.getUri());
  }
  if (!sharedRedis) {
    sharedRedis = new RedisMock();
  }
}

export async function clearTestState(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    const collections = mongoose.connection.collections;
    await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
  }
  if (sharedRedis) {
    await sharedRedis.flushall();
  }
}

export async function teardownTestEnv(): Promise<void> {
  if (sharedRedis) {
    sharedRedis.disconnect();
    sharedRedis = null;
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

beforeAll(async () => {
  await setupTestEnv();
});

afterEach(async () => {
  await clearTestState();
});

afterAll(async () => {
  await teardownTestEnv();
});

export interface MakeAppResult {
  app: ReturnType<typeof createApp>;
  redis: Redis;
  emitter: RealtimeEmitter;
  presence: PresenceService;
}

export const TEST_JWT_ACCESS_SECRET = 'test-access-secret-at-least-16-chars';
export const TEST_JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-16-chars';

export function makeApp(overrides?: {
  emitter?: RealtimeEmitter;
  presence?: PresenceService;
  webOrigin?: string;
  jwtAccessSecret?: string;
  jwtRefreshSecret?: string;
  isProd?: boolean;
  googleClientId?: string;
  fetchFn?: typeof fetch;
}): MakeAppResult {
  const redis = sharedRedis ?? new RedisMock();
  const emitter = overrides?.emitter ?? createNoopEmitter();
  const presence = overrides?.presence ?? createNoopPresence();
  const app = createApp({
    redis,
    emitter,
    presence,
    webOrigin: overrides?.webOrigin ?? 'http://localhost:3000',
    jwtAccessSecret: overrides?.jwtAccessSecret ?? TEST_JWT_ACCESS_SECRET,
    jwtRefreshSecret: overrides?.jwtRefreshSecret ?? TEST_JWT_REFRESH_SECRET,
    isProd: overrides?.isProd ?? false,
    googleClientId: overrides?.googleClientId,
    fetchFn: overrides?.fetchFn,
  });

  return { app, redis, emitter, presence };
}
