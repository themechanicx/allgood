import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { Message } from '../src/modules/messages/message.model.js';
import { PhoneInvite } from '../src/modules/users/phoneInvite.model.js';
import { makeApp, TEST_JWT_ACCESS_SECRET, TEST_JWT_REFRESH_SECRET } from './setup.js';

describe('phone auth, contacts lookup/invite, google auth, and call history', () => {
  it('registers and logs in with phone number, rejects duplicate phone, masks placeholder email', async () => {
    const { app } = makeApp();

    const reg = await request(app).post('/api/auth/register').send({
      phone: '9876543210',
      password: 'strong-password-123',
      name: 'Aarav',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.phone).toBe('+919876543210');
    expect(reg.body.user.email).toBe('');

    const dup = await request(app).post('/api/auth/register').send({
      phone: '+91 98765 43210',
      password: 'other-password-456',
      name: 'Aarav Clone',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('PHONE_TAKEN');

    const loginByPhone = await request(app).post('/api/auth/login').send({
      phone: '+919876543210',
      password: 'strong-password-123',
    });
    expect(loginByPhone.status).toBe(200);
    expect(loginByPhone.body.user.id).toBe(reg.body.user.id);

    const loginByIdentifier = await request(app).post('/api/auth/login').send({
      identifier: '9876543210',
      password: 'strong-password-123',
    });
    expect(loginByIdentifier.status).toBe(200);
    expect(loginByIdentifier.body.user.id).toBe(reg.body.user.id);
  });

  it('supports Case 1 (registered phone found & added) and Case 2 (unregistered phone -> pending invite -> auto-connect on signup)', async () => {
    const { app } = makeApp();

    const userA = await request(app).post('/api/auth/register').send({
      phone: '+919111111111',
      password: 'password-1234',
      name: 'Person A',
    });
    const tokenA = userA.body.accessToken as string;

    const userExisting = await request(app).post('/api/auth/register').send({
      phone: '+919222222222',
      password: 'password-1234',
      name: 'Existing Friend',
    });
    expect(userExisting.status).toBe(201);

    // Search by phone digits
    const searchRes = await request(app)
      .get('/api/users/search?q=9222222222')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body).toHaveLength(1);
    expect(searchRes.body[0].id).toBe(userExisting.body.user.id);

    // Case 1: Add existing Relay user by phone
    const addExisting = await request(app)
      .post('/api/contacts/by-phone')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ phone: '9222222222' });
    expect(addExisting.status).toBe(201);
    expect(addExisting.body.exists).toBe(true);
    expect(addExisting.body.alreadyContact).toBe(false);
    expect(addExisting.body.user.id).toBe(userExisting.body.user.id);

    // Case 2: Unregistered friend B -> returns invite URL & saves pending invite
    const addMissing = await request(app)
      .post('/api/contacts/by-phone')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ phone: '9333333333', displayName: 'Person B' });
    expect(addMissing.status).toBe(200);
    expect(addMissing.body.exists).toBe(false);
    expect(addMissing.body.phone).toBe('+919333333333');
    expect(addMissing.body.invite.inviteUrl).toContain('/signup?phone=%2B919333333333');
    expect(addMissing.body.invite.status).toBe('pending');

    // Batch lookup phones (system contacts import)
    const batch = await request(app)
      .post('/api/contacts/lookup-phones')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ phones: ['9222222222', '+91 93333 33333', '+919444444444'] });
    expect(batch.status).toBe(200);
    expect(batch.body.matched.map((u: { phone: string }) => u.phone)).toEqual(['+919222222222']);
    expect(batch.body.unmatchedPhones).toEqual(['+919333333333', '+919444444444']);

    // Person B joins Relay with that invited phone number -> auto-connects with A
    const userB = await request(app).post('/api/auth/register').send({
      phone: '+919333333333',
      password: 'password-1234',
      name: 'Person B',
    });
    expect(userB.status).toBe(201);

    const inviteDoc = await PhoneInvite.findOne({ phone: '+919333333333' }).lean();
    expect(inviteDoc?.status).toBe('accepted');

    const contactsA = await request(app)
      .get('/api/contacts')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(contactsA.status).toBe(200);
    expect(contactsA.body.map((u: { id: string }) => u.id)).toContain(userB.body.user.id);

    const convsB = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${userB.body.accessToken}`);
    expect(convsB.status).toBe(200);
    expect(convsB.body.length).toBeGreaterThanOrEqual(1);
  });

  it('reports Google provider disabled honestly and verifies tokens when GOOGLE_CLIENT_ID is set', async () => {
    const { app } = makeApp();
    const provDisabled = await request(app).get('/api/auth/providers');
    expect(provDisabled.status).toBe(200);
    expect(provDisabled.body.google.enabled).toBe(false);

    const unsetRes = await request(app).post('/api/auth/google').send({
      idToken: 'fake-token-longer-than-twenty-characters',
    });
    expect(unsetRes.status).toBe(503);
    expect(unsetRes.body.error.code).toBe('GOOGLE_AUTH_NOT_CONFIGURED');

    const { redis } = makeApp();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        aud: 'test-google-client.apps.googleusercontent.com',
        sub: 'google-sub-12345',
        email: 'google.user@example.com',
        email_verified: 'true',
        name: 'Google User',
      }),
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    try {
      const configuredApp = createApp({
        redis,
        jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
        jwtRefreshSecret: TEST_JWT_REFRESH_SECRET,
        googleClientId: 'test-google-client.apps.googleusercontent.com',
        isProd: false,
      });

      const provOn = await request(configuredApp).get('/api/auth/providers');
      expect(provOn.body.google).toEqual({
        enabled: true,
        clientId: 'test-google-client.apps.googleusercontent.com',
      });

      const okRes = await request(configuredApp).post('/api/auth/google').send({
        idToken: 'valid-google-id-token-over-20-chars',
      });
      expect(okRes.status).toBe(200);
      expect(okRes.body.user.email).toBe('google.user@example.com');
      expect(okRes.body.accessToken).toEqual(expect.any(String));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns call history from GET /api/calls/history and updates phone/websiteLink via PATCH /api/users/me', async () => {
    const { app } = makeApp();
    const u1 = await request(app).post('/api/auth/register').send({
      email: 'caller@example.com',
      password: 'password-1234',
      name: 'Caller',
    });
    const u2 = await request(app).post('/api/auth/register').send({
      email: 'callee@example.com',
      password: 'password-1234',
      name: 'Callee',
    });

    const patchRes = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${u1.body.accessToken}`)
      .send({
        phone: '9555555555',
        websiteLink: 'https://tarslabs.in',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.phone).toBe('+919555555555');
    expect(patchRes.body.websiteLink).toBe('https://tarslabs.in');

    const conv = await Conversation.create({
      type: 'direct',
      directKey: [u1.body.user.id, u2.body.user.id].sort().join(':'),
      members: [
        { userId: u1.body.user.id, role: 'member' },
        { userId: u2.body.user.id, role: 'member' },
      ],
    });
    await Message.create({
      conversationId: conv._id,
      senderId: u1.body.user.id,
      type: 'call',
      text: 'Video call',
      clientId: 'call-history-test-1',
      callInfo: {
        callId: 'c-123',
        kind: 'video',
        status: 'completed',
        durationSec: 125,
        participantIds: [u1.body.user.id, u2.body.user.id],
      },
    });

    const hist1 = await request(app)
      .get('/api/calls/history')
      .set('Authorization', `Bearer ${u1.body.accessToken}`);
    expect(hist1.status).toBe(200);
    expect(hist1.body).toHaveLength(1);
    expect(hist1.body[0].direction).toBe('outgoing');
    expect(hist1.body[0].durationSec).toBe(125);
    expect(hist1.body[0].peer.id).toBe(u2.body.user.id);

    const hist2 = await request(app)
      .get('/api/calls/history')
      .set('Authorization', `Bearer ${u2.body.accessToken}`);
    expect(hist2.status).toBe(200);
    expect(hist2.body[0].direction).toBe('incoming');
  });

  it('exchanges Google idToken via single-use 60s handoff code for Android Chrome Custom Tabs', async () => {
    const { app } = makeApp();
    const fakeIdToken = 'eyJhbGciOiJSUzI1NiJ9.google-handoff-test-token-payload.sig';

    const handoffRes = await request(app)
      .post('/api/auth/google-handoff')
      .send({ idToken: fakeIdToken })
      .expect(200);
    const code = handoffRes.body.code as string;
    expect(typeof code).toBe('string');
    expect(code.length).toBeGreaterThanOrEqual(20);

    const consumed = await request(app)
      .post('/api/auth/google-handoff/consume')
      .send({ code })
      .expect(200);
    expect(consumed.body.idToken).toBe(fakeIdToken);

    // Replay must be rejected with 410 HANDOFF_EXPIRED
    const replay = await request(app)
      .post('/api/auth/google-handoff/consume')
      .send({ code })
      .expect(410);
    expect(replay.body.error.code).toBe('HANDOFF_EXPIRED');
  });
});
