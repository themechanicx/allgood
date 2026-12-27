import http from 'node:http';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { listenHttpServer, startServer } from '../src/bootstrap.js';
import { loadConfig } from '../src/config.js';
import { errorHandler, HttpError } from '../src/lib/errors.js';
import { validate } from '../src/lib/validate.js';
import { makeApp, TEST_JWT_ACCESS_SECRET, TEST_JWT_REFRESH_SECRET } from './setup.js';

describe('health and server bootstrap', () => {
  it('GET /api/health returns 200 { ok: true }', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('unknown route returns 404 { error: { code: NOT_FOUND } }', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  it('returns 413 PAYLOAD_TOO_LARGE when JSON body exceeds 100kb and logs request via pinoHttp before express.json', async () => {
    const { redis } = makeApp();
    const logLines: string[] = [];
    const logger = pino(
      { level: 'info' },
      {
        write(chunk: string) {
          logLines.push(chunk);
        },
      },
    );

    const app = createApp({
      redis,
      logger,
      jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
      jwtRefreshSecret: TEST_JWT_REFRESH_SECRET,
    });
    const oversized = JSON.stringify({ data: 'x'.repeat(110 * 1024) });

    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(oversized);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body too large',
      },
    });

    const parsedLogs = logLines.map(
      (line) => JSON.parse(line) as { res?: { statusCode?: number } },
    );
    expect(parsedLogs.some((entry) => entry.res?.statusCode === 413)).toBe(true);
  });

  it('createApp throws when jwtAccessSecret or jwtRefreshSecret is missing or whitespace even when isProd is false', () => {
    const { redis } = makeApp();

    expect(() =>
      createApp({
        redis,
        isProd: false,
      } as never),
    ).toThrow(/jwtAccessSecret/i);

    expect(() =>
      createApp({
        redis,
        jwtAccessSecret: '   ',
        jwtRefreshSecret: TEST_JWT_REFRESH_SECRET,
        isProd: false,
      }),
    ).toThrow(/jwtAccessSecret/i);

    expect(() =>
      createApp({
        redis,
        jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
        jwtRefreshSecret: '',
        isProd: false,
      }),
    ).toThrow(/jwtRefreshSecret/i);

    expect(() =>
      createApp({
        redis,
        jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
        jwtRefreshSecret: '   ',
        isProd: false,
      }),
    ).toThrow(/jwtRefreshSecret/i);
  });
});

describe('startup listen and cleanup', () => {
  it('listenHttpServer rejects on EADDRINUSE instead of throwing an uncaught EventEmitter error', async () => {
    const occupied = http.createServer();
    await new Promise<void>((resolve) => {
      occupied.listen(0, '127.0.0.1', () => resolve());
    });
    const address = occupied.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const second = http.createServer();
    try {
      await expect(listenHttpServer(second, port, '127.0.0.1')).rejects.toThrow(/EADDRINUSE/);
    } finally {
      await new Promise<void>((resolve) => {
        occupied.close(() => resolve());
      });
    }
  });

  it('startServer cleans up in-memory mongo, redis, and db if startup fails after allocation', async () => {
    const stopMongo = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const disconnectRedis = vi.fn().mockResolvedValue(undefined);
    const disconnectDb = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const connectDb = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new Error('mongo connect boom'));

    const fakeRedis = { status: 'ready', quit: vi.fn(), disconnect: vi.fn() };

    await expect(
      startServer({
        logger: pino({ level: 'silent' }),
        config: {
          NODE_ENV: 'development',
          PORT: 0,
          USE_IN_MEMORY_DB: true,
          JWT_ACCESS_SECRET: 'access-secret-at-least-16',
          JWT_REFRESH_SECRET: 'refresh-secret-at-least-16',
          WEB_ORIGIN: 'http://localhost:3000',
          DEMO_BOT_ENABLED: true,
          TRUST_PROXY: 0,
        },
        createInMemoryResources: async () => ({
          mongoUrl: 'mongodb://127.0.0.1:27017/test',
          redis: fakeRedis as never,
          stopInMemoryMongo: stopMongo,
        }),
        connectDb: connectDb as never,
        disconnectDb,
        disconnectRedis: disconnectRedis as never,
      }),
    ).rejects.toThrow('mongo connect boom');

    expect(disconnectRedis).toHaveBeenCalledWith(fakeRedis);
    expect(disconnectDb).toHaveBeenCalledTimes(1);
    expect(stopMongo).toHaveBeenCalledTimes(1);
  });
});

describe('validate middleware and error handler', () => {
  it('returns 400 VALIDATION_ERROR with zod issues and overwrites req.body on success', async () => {
    const app = express();
    app.use(express.json());

    const bodySchema = z.object({
      name: z.string().trim().min(1),
    });

    app.post('/test-validate', validate(bodySchema), (req, res) => {
      res.status(200).json({ name: req.body.name });
    });
    app.get('/test-http-error', () => {
      throw new HttpError(409, 'EMAIL_TAKEN', 'Email already in use');
    });
    app.get('/test-unknown-error', () => {
      throw new Error('secret database crash');
    });
    app.use(errorHandler);

    const invalidRes = await request(app).post('/test-validate').send({ name: '   ' });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(invalidRes.body.error.details)).toBe(true);
    expect(invalidRes.body.error.details.length).toBeGreaterThan(0);

    const validRes = await request(app).post('/test-validate').send({ name: '  Alice  ' });
    expect(validRes.status).toBe(200);
    expect(validRes.body).toEqual({ name: 'Alice' });

    const httpErrRes = await request(app).get('/test-http-error');
    expect(httpErrRes.status).toBe(409);
    expect(httpErrRes.body).toEqual({
      error: {
        code: 'EMAIL_TAKEN',
        message: 'Email already in use',
      },
    });

    const unknownErrRes = await request(app).get('/test-unknown-error');
    expect(unknownErrRes.status).toBe(500);
    expect(unknownErrRes.body.error.code).toBe('INTERNAL_ERROR');
    expect(unknownErrRes.body.error.stack).toBeUndefined();
  });
});

describe('loadConfig', () => {
  const baseEnv = {
    JWT_ACCESS_SECRET: 'access-secret-at-least-16',
    JWT_REFRESH_SECRET: 'refresh-secret-at-least-16',
    WEB_ORIGIN: 'http://localhost:3000',
  };

  it('rejects USE_IN_MEMORY_DB=true when NODE_ENV=production', () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        NODE_ENV: 'production',
        USE_IN_MEMORY_DB: 'true',
      }),
    ).toThrow();
  });

  it('rejects missing MONGO_URL or REDIS_URL when USE_IN_MEMORY_DB is false', () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        NODE_ENV: 'development',
        USE_IN_MEMORY_DB: 'false',
      }),
    ).toThrow();
  });

  it('allows USE_IN_MEMORY_DB=true in non-production without MONGO_URL or REDIS_URL', () => {
    const cfg = loadConfig({
      ...baseEnv,
      USE_IN_MEMORY_DB: 'true',
    });

    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.PORT).toBe(4000);
    expect(cfg.USE_IN_MEMORY_DB).toBe(true);
    expect(cfg.DEMO_BOT_ENABLED).toBe(true);
    expect(cfg.TRUST_PROXY).toBe(0);
  });

  it('parses full production config cleanly', () => {
    const cfg = loadConfig({
      ...baseEnv,
      NODE_ENV: 'production',
      PORT: '8080',
      USE_IN_MEMORY_DB: 'false',
      MONGO_URL: 'mongodb://mongo:27017/relay',
      REDIS_URL: 'redis://redis:6379',
      DEMO_BOT_ENABLED: 'false',
      TRUST_PROXY: '2',
    });

    expect(cfg.NODE_ENV).toBe('production');
    expect(cfg.PORT).toBe(8080);
    expect(cfg.USE_IN_MEMORY_DB).toBe(false);
    expect(cfg.DEMO_BOT_ENABLED).toBe(false);
    expect(cfg.TRUST_PROXY).toBe(2);
  });

  it('rejects blind true, negative, or non-integer TRUST_PROXY values', () => {
    for (const invalid of ['true', 'false', '-1', '1.5', 'abc']) {
      expect(() =>
        loadConfig({
          ...baseEnv,
          USE_IN_MEMORY_DB: 'true',
          TRUST_PROXY: invalid,
        }),
      ).toThrow(/TRUST_PROXY/i);
    }

    expect(
      loadConfig({
        ...baseEnv,
        USE_IN_MEMORY_DB: 'true',
        TRUST_PROXY: '1',
      }).TRUST_PROXY,
    ).toBe(1);
  });
});
