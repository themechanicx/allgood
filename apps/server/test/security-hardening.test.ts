import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { makeApp, TEST_JWT_ACCESS_SECRET } from './setup.js';

async function register(
  app: ReturnType<typeof makeApp>['app'],
  email: string,
  name: string,
  phone?: string,
) {
  const res = await request(app).post('/api/auth/register').send({
    email,
    password: 'strong-password-123',
    name,
    ...(phone ? { phone } : {}),
  });
  expect(res.status).toBe(201);
  return { id: res.body.user.id as string, token: res.body.accessToken as string };
}

describe('Security hardening: auth, authorization, IDOR, PII redaction & rate limits', () => {
  it('emits standard X-RateLimit headers and isolates per-user two-step limits', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice-sec@sec.test', 'Alice');
    const bob = await register(app, 'bob-sec@sec.test', 'Bob');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.headers['x-ratelimit-limit']).toBe('300');
    expect(Number(meRes.headers['x-ratelimit-remaining'])).toBeGreaterThan(0);
    expect(Number(meRes.headers['x-ratelimit-reset'])).toBeGreaterThan(0);

    // Exhaust Alice's 5/min two-step PIN limit
    for (let i = 0; i < 5; i += 1) {
      const r = await request(app)
        .post('/api/users/me/two-step')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ pin: '123456', currentPassword: 'wrong-password' });
      expect(r.status).toBe(401);
    }

    const blocked = await request(app)
      .post('/api/users/me/two-step')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ pin: '123456', currentPassword: 'wrong-password' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Bob on the same IP MUST NOT be blocked (userOrIp scoping)
    const bobRes = await request(app)
      .post('/api/users/me/two-step')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ pin: '654321', currentPassword: 'strong-password-123' });
    expect(bobRes.status).toBe(200);
  });

  it('rejects JWT tokens with malformed non-ObjectId sub claims', async () => {
    const { app } = makeApp();
    const badToken = jwt.sign({ sub: 'not-a-valid-object-id', type: 'access' }, TEST_JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      expiresIn: '15m',
    });
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${badToken}`);
    expect(res.status).toBe(401);
  });

  it('blocks Call Link IDOR on private groups while generating high-entropy standalone links', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice-cl@sec.test', 'Alice');
    const bob = await register(app, 'bob-cl@sec.test', 'Bob');
    const mallory = await register(app, 'mallory-cl@sec.test', 'Mallory');

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Private Exec', memberIds: [bob.id] });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.id as string;

    const privateLink = await request(app)
      .post('/api/calls/links')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ title: 'Board Sync', kind: 'video', conversationId: groupId });
    expect(privateLink.status).toBe(201);
    expect(privateLink.body.code.length).toBeGreaterThanOrEqual(16);

    // Non-member Mallory MUST be denied (403)
    const malloryTry = await request(app)
      .get(`/api/calls/links/${privateLink.body.code}`)
      .set('Authorization', `Bearer ${mallory.token}`);
    expect(malloryTry.status).toBe(403);

    // Existing member Bob succeeds
    const bobTry = await request(app)
      .get(`/api/calls/links/${privateLink.body.code}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobTry.status).toBe(200);

    // Standalone call link (no private group) still creates an ephemeral room and allows joining
    const openLink = await request(app)
      .post('/api/calls/links')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ title: 'Open Standup', kind: 'audio' });
    expect(openLink.status).toBe(201);
    const malloryOpen = await request(app)
      .get(`/api/calls/links/${openLink.body.code}`)
      .set('Authorization', `Bearer ${mallory.token}`);
    expect(malloryOpen.status).toBe(200);
    expect(malloryOpen.body.conversationId).toBeTruthy();
  });

  it('strips self-only security metadata from peer search and phone lookups', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice-pii@sec.test', 'Alice', '+919876543210');
    const bob = await register(app, 'bob-pii@sec.test', 'Bob', '+919876543211');

    // Enable 2-step PIN and Family Guardian for Alice
    await request(app)
      .post('/api/users/me/two-step')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ pin: '123456', currentPassword: 'strong-password-123' })
      .expect(200);
    await request(app)
      .patch('/api/users/me/guardian')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ guardianUserId: bob.id })
      .expect(200);

    const searchRes = await request(app)
      .get('/api/users/search?q=Alice')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body).toHaveLength(1);
    const peer = searchRes.body[0];
    expect(peer.privacy).toBeUndefined();
    expect(peer.chatFolders).toBeUndefined();
    expect(peer.guardianUserId).toBeUndefined();
    expect(peer.hasTwoStepPin).toBeUndefined();
    expect(peer.passkeyCount).toBeUndefined();

    const lookupRes = await request(app)
      .post('/api/contacts/lookup-phones')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ phones: ['+919876543210'] });
    expect(lookupRes.status).toBe(200);
    const matched = lookupRes.body.matched[0];
    expect(matched.privacy).toBeUndefined();
    expect(matched.guardianUserId).toBeUndefined();
    expect(matched.hasTwoStepPin).toBeUndefined();
  });

  it('prevents Business label IDOR / prototype keys and demo-to-real device-key scraping', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice-biz@sec.test', 'Alice');
    const bob = await register(app, 'bob-biz@sec.test', 'Bob');
    const carol = await register(app, 'carol-biz@sec.test', 'Carol');

    // Invalid / prototype-like conversation ID rejected with 400
    await request(app)
      .put('/api/business/me/labels/__proto__')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ labelIds: ['vip'] })
      .expect(400);

    // Conversation Alice does NOT belong to rejected by assertMember (404 masks existence)
    const bobCarolDm = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userId: carol.id })
      .expect(201);
    await request(app)
      .put(`/api/business/me/labels/${bobCarolDm.body.id}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ labelIds: ['vip'] })
      .expect(404);

    // Demo user cannot fetch real user's device keys
    const demoRes = await request(app).post('/api/demo');
    expect(demoRes.status).toBe(201);
    await request(app)
      .get(`/api/keys/users/${alice.id}`)
      .set('Authorization', `Bearer ${demoRes.body.accessToken}`)
      .expect(403);
  });
});
