import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { Message } from '../src/modules/messages/message.model.js';
import type { MessageService } from '../src/modules/messages/message.service.js';
import { User } from '../src/modules/users/user.model.js';
import type { RealtimeEmitter } from '../src/realtime/types.js';
import { makeApp } from './setup.js';

async function register(
  app: ReturnType<typeof makeApp>['app'],
  payload: { email?: string; phone?: string; password: string; name: string },
) {
  const res = await request(app).post('/api/auth/register').send(payload);
  expect(res.status).toBe(201);
  return { id: res.body.user.id as string, token: res.body.accessToken as string };
}

describe('Unified email/phone linking & duplicate account merge', () => {
  it('merges duplicate phone + email accounts so contacts see 1 chat with all messages', async () => {
    const events: Array<{ userId: string; event: string; payload: unknown }> = [];
    const emitter: RealtimeEmitter = {
      toUser(userId, event, ...args) {
        events.push({ userId, event, payload: args[0] });
      },
      toConversation() {},
      async joinConversation() {},
      async leaveConversation() {},
    };

    const { app } = makeApp({ emitter });
    const son = await register(app, {
      email: 'son@merge.test',
      password: 'strong-password-123',
      name: 'Son',
    });
    const momEmail = await register(app, {
      email: 'mom@merge.test',
      password: 'mom-email-password',
      name: 'Mom',
    });
    const momPhone = await register(app, {
      phone: '+919876543210',
      password: 'mom-phone-password',
      name: 'Mom Phone',
    });

    const messageService = app.locals.messageService as MessageService;

    // Son starts a chat with Mom's email account (2 messages)
    const convEmailRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${son.token}`)
      .send({ userId: momEmail.id });
    expect(convEmailRes.status).toBe(201);
    const convEmailId = convEmailRes.body.id as string;

    await messageService.create({
      conversationId: convEmailId,
      senderId: son.id,
      clientId: 'c1',
      type: 'text',
      text: 'Hi Mom (email)',
    });
    await messageService.create({
      conversationId: convEmailId,
      senderId: momEmail.id,
      clientId: 'c2',
      type: 'text',
      text: 'Hello beta (email)',
    });

    // Son also starts a chat with Mom's separate phone account (2 messages)
    const convPhoneRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${son.token}`)
      .send({ userId: momPhone.id });
    expect(convPhoneRes.status).toBe(201);
    const convPhoneId = convPhoneRes.body.id as string;

    await messageService.create({
      conversationId: convPhoneId,
      senderId: son.id,
      clientId: 'c3',
      type: 'text',
      text: 'Hi Mom (phone)',
    });
    await messageService.create({
      conversationId: convPhoneId,
      senderId: momPhone.id,
      clientId: 'c4',
      type: 'text',
      text: 'Hello beta (phone)',
    });

    // Before merge, Son sees 2 separate chats
    const beforeConvs = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${son.token}`);
    expect(beforeConvs.body).toHaveLength(2);

    // Wrong password rejected
    await request(app)
      .post('/api/auth/merge-account')
      .set('Authorization', `Bearer ${momEmail.token}`)
      .send({ identifier: '+919876543210', password: 'wrong-password' })
      .expect(401);

    // Self merge rejected
    await request(app)
      .post('/api/auth/merge-account')
      .set('Authorization', `Bearer ${momEmail.token}`)
      .send({ identifier: 'mom@merge.test', password: 'mom-email-password' })
      .expect(400);

    // Merge Mom's phone account into Mom's email account
    const mergeRes = await request(app)
      .post('/api/auth/merge-account')
      .set('Authorization', `Bearer ${momEmail.token}`)
      .send({ identifier: '+919876543210', password: 'mom-phone-password' });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.mergedConversations).toBe(1);
    expect(mergeRes.body.mergedMessages).toBe(2);
    expect(mergeRes.body.user.email).toBe('mom@merge.test');
    expect(mergeRes.body.user.phone).toBe('+919876543210');

    // Duplicate user deleted
    expect(await User.findById(momPhone.id)).toBeNull();

    // Son now sees exactly 1 conversation with all 4 messages
    const afterConvs = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${son.token}`);
    expect(afterConvs.body).toHaveLength(1);
    expect(afterConvs.body[0].id).toBe(convEmailId);

    const msgs = await Message.find({ conversationId: convEmailId }).sort({ createdAt: 1 }).lean();
    expect(msgs).toHaveLength(4);
    expect(msgs.map((m) => m.text)).toEqual([
      'Hi Mom (email)',
      'Hello beta (email)',
      'Hi Mom (phone)',
      'Hello beta (phone)',
    ]);

    // Real-time removal emitted for duplicate conversation
    expect(
      events.some(
        (e) =>
          e.userId === son.id &&
          e.event === 'conversation:removed' &&
          (e.payload as { conversationId?: string }).conversationId === convPhoneId,
      ),
    ).toBe(true);

    // Mom can now log in with EITHER email OR phone using her target password
    await request(app)
      .post('/api/auth/login')
      .send({ identifier: '+919876543210', password: 'mom-email-password' })
      .expect(200);
    await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mom@merge.test', password: 'mom-email-password' })
      .expect(200);
  });

  it('links email on phone account and merges a Google account via googleIdToken', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        aud: 'test-google-client-id',
        sub: 'google-sub-mom-123',
        email: 'mom.google@gmail.com',
        email_verified: true,
        name: 'Mom Google',
      }),
    })) as unknown as typeof fetch;

    const { app } = makeApp({
      googleClientId: 'test-google-client-id',
      fetchFn: fetchMock,
    });

    // Phone-only user can link a real email via PATCH /api/users/me
    const phoneOnly = await register(app, {
      phone: '+919800011122',
      password: 'strong-password-123',
      name: 'Dad',
    });
    const patched = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${phoneOnly.token}`)
      .send({ email: 'dad@family.test' });
    expect(patched.status).toBe(200);
    expect(patched.body.email).toBe('dad@family.test');
    expect(patched.body.phone).toBe('+919800011122');

    // Separate Google account merges cleanly into Mom's phone account
    const gRes = await request(app)
      .post('/api/auth/google')
      .send({ idToken: 'valid-google-id-token-placeholder' });
    expect(gRes.status).toBe(200);
    const momGoogleId = gRes.body.user.id as string;

    const momPhone = await register(app, {
      phone: '+919811122233',
      password: 'strong-password-123',
      name: 'Mom Phone',
    });

    const mergeRes = await request(app)
      .post('/api/auth/merge-account')
      .set('Authorization', `Bearer ${momPhone.token}`)
      .send({ googleIdToken: 'valid-google-id-token-placeholder' });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.user.email).toBe('mom.google@gmail.com');
    expect(mergeRes.body.user.phone).toBe('+919811122233');
    expect(await User.findById(momGoogleId)).toBeNull();
  });
});
