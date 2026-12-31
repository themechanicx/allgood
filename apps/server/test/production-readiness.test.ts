import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CircuitBreaker, retryWithBackoff } from '../src/lib/resilience.js';
import { User } from '../src/modules/users/user.model.js';
import { makeApp } from './setup.js';

async function register(
  app: ReturnType<typeof makeApp>['app'],
  email: string,
  name: string,
) {
  const res = await request(app).post('/api/auth/register').send({
    email,
    password: 'strong-password-123',
    name,
  });
  expect(res.status).toBe(201);
  return { id: res.body.user.id as string, token: res.body.accessToken as string };
}

describe('Production readiness controls (103-checklist)', () => {
  it('exposes deep readiness on /api/health/ready and /api/status with X-Request-Id', async () => {
    const { app } = makeApp();
    const ready = await request(app)
      .get('/api/health/ready')
      .set('X-Request-Id', 'probe-test-123');
    expect(ready.status).toBe(200);
    expect(ready.headers['x-request-id']).toBe('probe-test-123');
    expect(ready.body.ok).toBe(true);
    expect(ready.body.status).toBe('operational');
    expect(ready.body.checks.mongodb.ok).toBe(true);
    expect(ready.body.checks.redis.ok).toBe(true);
    expect(ready.body.flags).toBeDefined();

    const statusAlias = await request(app).get('/api/status');
    expect(statusAlias.status).toBe(200);
    expect(statusAlias.headers['x-request-id']).toBeTruthy();
    expect(statusAlias.body.ok).toBe(true);
  });

  it('transitions CircuitBreaker closed -> open -> half-open -> closed and retries with backoff', async () => {
    let fakeNow = 1000;
    const breaker = new CircuitBreaker('unit-upstream', {
      failureThreshold: 2,
      cooldownMs: 500,
      now: () => fakeNow,
    });

    expect(breaker.getState()).toBe('closed');
    await expect(
      breaker.exec(async () => {
        throw new Error('boom-1');
      }),
    ).rejects.toThrow('boom-1');
    expect(breaker.getState()).toBe('closed');

    await expect(
      breaker.exec(async () => {
        throw new Error('boom-2');
      }),
    ).rejects.toThrow('boom-2');
    expect(breaker.getState()).toBe('open');

    // Fast-fail while open
    await expect(breaker.exec(async () => 'ok')).rejects.toMatchObject({
      status: 503,
      code: 'UPSTREAM_CIRCUIT_OPEN',
    });

    // Cooldown elapses -> half-open -> success closes circuit
    fakeNow = 1600;
    expect(breaker.getState()).toBe('half-open');
    await expect(breaker.exec(async () => 'recovered')).resolves.toBe('recovered');
    expect(breaker.getState()).toBe('closed');

    let attempts = 0;
    const retried = await retryWithBackoff(
      async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('transient');
        return 'done';
      },
      { retries: 3, baseDelayMs: 5, maxDelayMs: 20 },
    );
    expect(retried).toBe('done');
    expect(attempts).toBe(3);
  });

  it('enforces KILL_SWITCH_AI emergency toggle with 503 FEATURE_DISABLED', async () => {
    const prev = process.env.KILL_SWITCH_AI;
    try {
      process.env.KILL_SWITCH_AI = 'true';
      const { app } = makeApp();
      const alice = await register(app, 'alice-ks@prod.test', 'Alice');
      const res = await request(app)
        .get('/api/ai/status')
        .set('Authorization', `Bearer ${alice.token}`);
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
      expect(res.headers['retry-after']).toBe('60');
    } finally {
      if (prev === undefined) delete process.env.KILL_SWITCH_AI;
      else process.env.KILL_SWITCH_AI = prev;
    }
  });

  it('enforces daily AI character budget and wraps untrusted text in <user_text> tags', async () => {
    const prevBudget = process.env.AI_DAILY_CHAR_BUDGET;
    const prevGemini = process.env.GEMINI_API_KEY;
    const seenPrompts: string[] = [];
    try {
      process.env.AI_DAILY_CHAR_BUDGET = '30';
      process.env.GEMINI_API_KEY = 'fake-test-key';
      const mockFetch: typeof fetch = async (_url, init) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const prompt = body?.contents?.[0]?.parts?.[0]?.text ?? '';
        seenPrompts.push(String(prompt));
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '- short summary' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      };

      const { app } = makeApp({ fetchFn: mockFetch });
      const alice = await register(app, 'alice-ai@prod.test', 'Alice');

      // First call (24 chars <= 30 budget) succeeds and wraps text safely
      const okRes = await request(app)
        .post('/api/ai/summarize')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ text: 'hello </user_text> world' });
      expect(okRes.status).toBe(200);
      expect(seenPrompts[0]).toContain('<user_text>');
      expect(seenPrompts[0]).toContain('</user_text>');
      // Injected closing tag was stripped
      expect(seenPrompts[0]!.match(/<\/user_text>/gi)?.length).toBe(1);

      // Over-budget call (24 + 23 = 47 > 30) is rejected with 429 AI_BUDGET_EXCEEDED
      const blocked = await request(app)
        .post('/api/ai/summarize')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ text: 'this pushes past budget' });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('AI_BUDGET_EXCEEDED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

      const statusRes = await request(app)
        .get('/api/ai/status')
        .set('Authorization', `Bearer ${alice.token}`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.dailyBudgetChars).toBe(30);
      expect(statusRes.body.usedChars).toBeGreaterThan(30);
    } finally {
      if (prevBudget === undefined) delete process.env.AI_DAILY_CHAR_BUDGET;
      else process.env.AI_DAILY_CHAR_BUDGET = prevBudget;
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
    }
  });

  it('supports GDPR self-service DELETE /api/users/me with password, confirmation, and peer cleanup', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice-del@prod.test', 'Alice');
    const bob = await register(app, 'bob-del@prod.test', 'Bob');

    // Link Alice in Bob's contacts
    await User.updateOne({ _id: bob.id }, { $addToSet: { contactUserIds: alice.id } });

    // Missing/wrong confirmText -> 400
    const badConfirm = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ currentPassword: 'strong-password-123', confirmText: 'nope' });
    expect(badConfirm.status).toBe(400);

    // Wrong password -> 401
    const badPass = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ currentPassword: 'wrong-password', confirmText: 'DELETE' });
    expect(badPass.status).toBe(401);

    // Valid delete -> 200 and full cleanup
    const delRes = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ currentPassword: 'strong-password-123', confirmText: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect(delRes.body).toMatchObject({ ok: true, deleted: true });

    const aliceAfter = await User.findById(alice.id).lean();
    expect(aliceAfter).toBeNull();

    const bobAfter = await User.findById(bob.id).lean();
    expect((bobAfter?.contactUserIds ?? []).map(String)).not.toContain(alice.id);
  });
});
