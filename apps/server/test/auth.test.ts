import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';
import { isScryptHash, verifyPassword } from '../src/lib/password.js';
import { RefreshToken } from '../src/modules/auth/refreshToken.model.js';
import { User } from '../src/modules/users/user.model.js';
import { makeApp, TEST_JWT_ACCESS_SECRET, TEST_JWT_REFRESH_SECRET } from './setup.js';

function getSetCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function findRefreshSetCookie(res: request.Response): string | undefined {
  return getSetCookies(res).find((cookie) => cookie.startsWith('rt='));
}

function extractCookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}

function extractCookieValue(setCookie: string): string {
  const pair = extractCookiePair(setCookie);
  const idx = pair.indexOf('=');
  return idx >= 0 ? pair.slice(idx + 1) : '';
}

describe('auth routes', () => {
  it('POST /api/auth/register creates user, stores sha256 hashed rt, sets HttpOnly SameSite=Lax Path=/api/auth cookie, and returns 201 { user, accessToken }', async () => {
    const { app } = makeApp();

    const res = await request(app).post('/api/auth/register').send({
      email: '  Alice@Example.com ',
      password: 'strong-password-123',
      name: '  Alice  ',
    });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: 'alice@example.com',
      name: 'Alice',
      avatarUrl: null,
      bio: null,
      guardianUserId: null,
      hasTwoStepPin: false,
      passkeyCount: 0,
      privacy: {
        showLastSeen: 'everyone',
        sendReadReceipts: true,
        about: 'everyone',
        blockUnknownScreenShare: true,
        defaultSecretChats: false,
        disableLinkPreviews: false,
        groupAdd: 'everyone',
        hideMessagePreview: false,
        profilePhoto: 'everyone',
        relayCallsOnly: false,
        scamShieldEnabled: true,
        silenceUnknownCallers: false,
      },
      chatFolders: ['Work', 'Family', 'Personal'],
      lastSeen: null,
      isDemo: false,
      isBot: false,
    });
    expect(res.body.user.passwordHash).toBeUndefined();

    const rtCookie = findRefreshSetCookie(res);
    expect(rtCookie).toBeDefined();
    expect(rtCookie).toMatch(/;\s*HttpOnly/i);
    expect(rtCookie).toMatch(/;\s*SameSite=Lax/i);
    expect(rtCookie).toMatch(/;\s*Path=\/api\/auth/i);
    expect(rtCookie).not.toMatch(/;\s*Secure/i);

    const rawRefresh = decodeURIComponent(extractCookieValue(rtCookie!));
    const expectedHash = crypto.createHash('sha256').update(rawRefresh).digest('hex');

    const storedToken = await RefreshToken.findOne({ hash: expectedHash }).lean();
    expect(storedToken).not.toBeNull();
    expect(storedToken?.revokedAt).toBeNull();
    expect(storedToken?.userId.toString()).toBe(res.body.user.id);
    expect(await RefreshToken.findOne({ hash: rawRefresh }).lean()).toBeNull();

    const storedUser = await User.findById(res.body.user.id).lean();
    expect(storedUser).not.toBeNull();
    expect(storedUser?.expiresAt).toBeUndefined();
    expect(storedUser?.passwordHash).not.toBe('strong-password-123');
    expect(isScryptHash(storedUser!.passwordHash)).toBe(true);
    expect(await verifyPassword('strong-password-123', storedUser!.passwordHash)).toBe(true);

    const accessPayload = jwt.decode(res.body.accessToken) as { sub?: string; exp?: number; iat?: number };
    expect(accessPayload.sub).toBe(res.body.user.id);
    expect((accessPayload.exp ?? 0) - (accessPayload.iat ?? 0)).toBe(15 * 60);

    await Promise.all([User.init(), RefreshToken.init()]);

    const userIndexes = await User.collection.indexes();
    const userTtlIndex = userIndexes.find(
      (idx) => idx.key?.expiresAt === 1 && idx.expireAfterSeconds === 24 * 60 * 60,
    );
    expect(userTtlIndex).toBeDefined();

    const rtIndexes = await RefreshToken.collection.indexes();
    const rtTtlIndex = rtIndexes.find(
      (idx) => idx.key?.expiresAt === 1 && idx.expireAfterSeconds === 0,
    );
    expect(rtTtlIndex).toBeDefined();
  });

  it('POST /api/auth/register returns 409 EMAIL_TAKEN for duplicate email', async () => {
    const { app } = makeApp();

    const first = await request(app).post('/api/auth/register').send({
      email: 'bob@example.com',
      password: 'password-1234',
      name: 'Bob',
    });
    expect(first.status).toBe(201);

    const duplicate = await request(app).post('/api/auth/register').send({
      email: 'BOB@example.com',
      password: 'other-password-5678',
      name: 'Bob Clone',
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('POST /api/auth/login succeeds with valid credentials and returns 401 INVALID_CREDENTIALS for wrong password, unknown email, or bot user', async () => {
    const { app } = makeApp();

    const reg = await request(app).post('/api/auth/register').send({
      email: 'carol@example.com',
      password: 'correct-horse-battery',
      name: 'Carol',
    });
    expect(reg.status).toBe(201);

    const okRes = await request(app).post('/api/auth/login').send({
      email: 'CAROL@example.com',
      password: 'correct-horse-battery',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.accessToken).toEqual(expect.any(String));
    expect(okRes.body.user.email).toBe('carol@example.com');
    expect(okRes.body.user.passwordHash).toBeUndefined();
    expect(findRefreshSetCookie(okRes)).toBeDefined();

    const wrongPw = await request(app).post('/api/auth/login').send({
      email: 'carol@example.com',
      password: 'wrong-password',
    });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('INVALID_CREDENTIALS');

    const unknownEmail = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'correct-horse-battery',
    });
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');

    const botPasswordHash = await bcrypt.hash('bot-secret-password', 10);
    await User.create({
      email: 'bot@example.com',
      passwordHash: botPasswordHash,
      name: 'Demo Bot',
      isDemo: true,
      isBot: true,
    });
    const botLogin = await request(app).post('/api/auth/login').send({
      email: 'bot@example.com',
      password: 'bot-secret-password',
    });
    expect(botLogin.status).toBe(401);
    expect(botLogin.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('GET /api/auth/me returns 401 without or with invalid token, and 200 { user } with valid token', async () => {
    const { app } = makeApp();

    const missing = await request(app).get('/api/auth/me');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    const invalid = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-real-jwt');
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    const reg = await request(app).post('/api/auth/register').send({
      email: 'dave@example.com',
      password: 'password-1234',
      name: 'Dave',
    });
    expect(reg.status).toBe(201);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ user: reg.body.user });
    expect(me.body.user.passwordHash).toBeUndefined();
  });

  it('POST /api/auth/refresh rotates rt cookie, keeps revoked row, and revokes ALL user tokens on reuse', async () => {
    const { app } = makeApp();

    const missing = await request(app).post('/api/auth/refresh');
    expect(missing.status).toBe(401);

    const reg = await request(app).post('/api/auth/register').send({
      email: 'eve@example.com',
      password: 'password-1234',
      name: 'Eve',
    });
    expect(reg.status).toBe(201);

    const cookie1Set = findRefreshSetCookie(reg)!;
    const cookie1Pair = extractCookiePair(cookie1Set);
    const cookie1Hash = crypto
      .createHash('sha256')
      .update(decodeURIComponent(extractCookieValue(cookie1Set)))
      .digest('hex');

    const refresh1 = await request(app).post('/api/auth/refresh').set('Cookie', cookie1Pair);
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.accessToken).toEqual(expect.any(String));

    const cookie2Set = findRefreshSetCookie(refresh1)!;
    expect(cookie2Set).toBeDefined();
    const cookie2Pair = extractCookiePair(cookie2Set);
    expect(cookie2Pair).not.toBe(cookie1Pair);

    // Rotated token row must be retained with revokedAt set (not deleted) for reuse detection.
    const oldRow = await RefreshToken.findOne({ hash: cookie1Hash }).lean();
    expect(oldRow).not.toBeNull();
    expect(oldRow?.revokedAt).toBeInstanceOf(Date);

    // Normal rotation with the new cookie succeeds.
    const refresh2 = await request(app).post('/api/auth/refresh').set('Cookie', cookie2Pair);
    expect(refresh2.status).toBe(200);
    const cookie3Pair = extractCookiePair(findRefreshSetCookie(refresh2)!);

    // Reusing the old cookie returns 401 TOKEN_REUSED and revokes all tokens for the user.
    const reuse = await request(app).post('/api/auth/refresh').set('Cookie', cookie1Pair);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('TOKEN_REUSED');

    // Even the newest rotated cookie must now be rejected.
    const afterReuse = await request(app).post('/api/auth/refresh').set('Cookie', cookie3Pair);
    expect(afterReuse.status).toBe(401);
  });

  it('POST /api/auth/logout revokes token, clears rt cookie with matching options, returns 204, and subsequent refresh fails', async () => {
    const { app } = makeApp();

    const reg = await request(app).post('/api/auth/register').send({
      email: 'frank@example.com',
      password: 'password-1234',
      name: 'Frank',
    });
    const rtCookie = findRefreshSetCookie(reg)!;
    const rtPair = extractCookiePair(rtCookie);

    const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', rtPair);
    expect(logoutRes.status).toBe(204);

    const clearedCookie = findRefreshSetCookie(logoutRes);
    expect(clearedCookie).toBeDefined();
    expect(clearedCookie).toMatch(/rt=;/);
    expect(clearedCookie).toMatch(/;\s*Path=\/api\/auth/i);
    expect(clearedCookie).toMatch(/;\s*SameSite=Lax/i);
    expect(clearedCookie).toMatch(/;\s*HttpOnly/i);

    const refreshAfterLogout = await request(app).post('/api/auth/refresh').set('Cookie', rtPair);
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('sets Secure attribute on rt cookie when isProd is true', async () => {
    const { app } = makeApp({ isProd: true });

    const reg = await request(app).post('/api/auth/register').send({
      email: 'prod@example.com',
      password: 'password-1234',
      name: 'Prod User',
    });
    expect(reg.status).toBe(201);
    const rtCookie = findRefreshSetCookie(reg)!;
    expect(rtCookie).toMatch(/;\s*Secure/i);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', extractCookiePair(rtCookie));
    expect(logoutRes.status).toBe(204);
    expect(findRefreshSetCookie(logoutRes)).toMatch(/;\s*Secure/i);
  });

  it('rate limits login to 10 requests per minute per IP (11th returns 429 RATE_LIMITED)', async () => {
    const { app } = makeApp();

    for (let i = 0; i < 10; i++) {
      const res = await request(app).post('/api/auth/login').send({
        email: 'ratelimit@example.com',
        password: 'wrong-password',
      });
      expect(res.status).toBe(401);
    }

    const eleventh = await request(app).post('/api/auth/login').send({
      email: 'ratelimit@example.com',
      password: 'wrong-password',
    });
    expect(eleventh.status).toBe(429);
    expect(eleventh.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests',
      },
    });
  });

  it('separates rate-limit buckets by X-Forwarded-For when trustProxy=1 and ignores it when trustProxy=0', async () => {
    const { redis } = makeApp();

    const trustedApp = createApp({
      redis,
      jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
      jwtRefreshSecret: TEST_JWT_REFRESH_SECRET,
      isProd: false,
      trustProxy: 1,
    });

    for (let i = 0; i < 10; i++) {
      const res = await request(trustedApp)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email: 'xff@example.com', password: 'wrong-password' });
      expect(res.status).toBe(401);
    }

    const blocked = await request(trustedApp)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ email: 'xff@example.com', password: 'wrong-password' });
    expect(blocked.status).toBe(429);

    const separateClient = await request(trustedApp)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.20')
      .send({ email: 'xff@example.com', password: 'wrong-password' });
    expect(separateClient.status).toBe(401);

    const { redis: untrustedRedis } = makeApp();
    const untrustedApp = createApp({
      redis: untrustedRedis,
      jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
      jwtRefreshSecret: TEST_JWT_REFRESH_SECRET,
      isProd: false,
      trustProxy: 0,
    });

    for (let i = 0; i < 10; i++) {
      const res = await request(untrustedApp)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `198.51.100.${i + 1}`)
        .send({ email: 'spoof@example.com', password: 'wrong-password' });
      expect(res.status).toBe(401);
    }

    const spoofBlocked = await request(untrustedApp)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.250')
      .send({ email: 'spoof@example.com', password: 'wrong-password' });
    expect(spoofBlocked.status).toBe(429);
  });

  it('redacts authorization, cookie, and set-cookie headers in logs even with a raw custom pino logger', async () => {
    const { redis } = makeApp();
    const rawLogLines: string[] = [];
    const rawLogger = pino(
      { level: 'info' },
      {
        write(chunk: string) {
          rawLogLines.push(chunk);
        },
      },
    );

    const app = createApp({
      redis,
      logger: rawLogger,
      jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
      jwtRefreshSecret: TEST_JWT_REFRESH_SECRET,
      isProd: false,
    });

    const reg = await request(app).post('/api/auth/register').send({
      email: 'redact@example.com',
      password: 'password-1234',
      name: 'Redact User',
    });
    expect(reg.status).toBe(201);
    const accessToken = reg.body.accessToken as string;
    const rtSetCookie = findRefreshSetCookie(reg)!;
    const rtPair = extractCookiePair(rtSetCookie);
    const rawRefresh = decodeURIComponent(extractCookieValue(rtSetCookie));

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);

    const ref = await request(app).post('/api/auth/refresh').set('Cookie', rtPair);
    expect(ref.status).toBe(200);
    const nextRefresh = decodeURIComponent(extractCookieValue(findRefreshSetCookie(ref)!));

    const combinedRawLogs = rawLogLines.join('\n');
    expect(combinedRawLogs).not.toContain(accessToken);
    expect(combinedRawLogs).not.toContain(rawRefresh);
    expect(combinedRawLogs).not.toContain(nextRefresh);

    const parsed = rawLogLines.map(
      (line) =>
        JSON.parse(line) as {
          req?: { headers?: Record<string, unknown> };
          res?: { headers?: Record<string, unknown> };
        },
    );
    expect(parsed.some((entry) => entry.req?.headers?.authorization === '[REDACTED]')).toBe(true);
    expect(parsed.some((entry) => entry.req?.headers?.cookie === '[REDACTED]')).toBe(true);
    expect(parsed.some((entry) => entry.res?.headers?.['set-cookie'] === '[REDACTED]')).toBe(true);

    const sharedLogLines: string[] = [];
    const sharedLogger = createLogger({
      level: 'info',
      destination: {
        write(chunk: string) {
          sharedLogLines.push(chunk);
        },
      },
    });
    sharedLogger.info({
      req: { headers: { authorization: 'Bearer direct-secret', cookie: 'rt=direct-cookie' } },
      res: { headers: { 'set-cookie': ['rt=direct-set-cookie'] } },
    });
    const combinedSharedLogs = sharedLogLines.join('\n');
    expect(combinedSharedLogs).not.toContain('direct-secret');
    expect(combinedSharedLogs).not.toContain('direct-cookie');
    expect(combinedSharedLogs).not.toContain('direct-set-cookie');
  });
});
