import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import https from 'node:https';
import { PassThrough } from 'node:stream';
import RedisMock from 'ioredis-mock';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/db.js';
import { createStorageService } from '../src/lib/storage.js';
import { signCallRejectToken } from '../src/modules/calls/call.routes.js';
import { createCallService } from '../src/modules/calls/call.service.js';
import { isBlockedIp } from '../src/modules/links/linkPreview.routes.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import type { PushPayload, PushService } from '../src/modules/push/push.service.js';
import { createNoopEmitter, createNoopPresence } from '../src/realtime/types.js';

let mongo: MongoMemoryServer;
let redis: InstanceType<typeof RedisMock>;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri());
  redis = new RedisMock();
}, 60_000);

afterAll(async () => {
  await disconnectDb();
  await mongo?.stop();
});

beforeEach(async () => {
  await redis.flushall();
});

function createFakePush() {
  const sent: Array<{ userId: string; payload: PushPayload }> = [];
  const service: PushService = {
    enabled: true,
    fcmEnabled: false,
    publicKey: 'TEST_PUBLIC_KEY',
    saveSubscription: async () => undefined,
    removeSubscription: async () => undefined,
    saveFcmToken: async () => undefined,
    removeFcmToken: async () => undefined,
    getSubscriptionCount: async () => 1,
    getFcmTokenCount: async () => 0,
    subscribeNativeStream: () => () => undefined,
    clearPendingCall: () => undefined,
    hasNativeListeners: () => false,
    getNativeStreamCount: () => 0,
    disconnectNativeStreams: () => undefined,
    sendTestPush: async () => ({
      enabled: true,
      fcmEnabled: false,
      subscriptionCount: 1,
      fcmTokenCount: 0,
      sent: 1,
      fcmSent: 0,
      failed: 0,
      lastError: null,
    }),
    notifyUser: async (userId, payload) => {
      sent.push({ userId, payload });
    },
  };
  return { sent, service };
}

async function signup(app: ReturnType<typeof createApp>, phone: string, name: string) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ phone, name, password: 'password-1234' });
  expect(res.status).toBe(201);
  return { token: res.body.accessToken as string, user: res.body.user as { id: string } };
}

describe('Power & Background-Call Upgrade integration tests', () => {
  it('supports folders, conversation meta (pin/archive/folder/lock), clear & delete chat with auto-unhide', async () => {
    const app = createApp({
      redis: redis as never,
      jwtAccessSecret: 'test-access-secret-12345',
      jwtRefreshSecret: 'test-refresh-secret-12345',
    });
    const suffix = Date.now().toString().slice(-6);
    const a = await signup(app, `+919111${suffix}`, 'Alice');
    const b = await signup(app, `+919222${suffix}`, 'Bob');

    // Folders CRUD
    const fRes = await request(app)
      .put('/api/users/me/folders')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ folders: ['Work', 'work', 'Travel'] });
    expect(fRes.status).toBe(200);
    expect(fRes.body.chatFolders).toEqual(['Work', 'Travel']);

    // Direct chat
    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ userId: b.user.id });
    expect(convRes.status).toBe(201);
    const convId = convRes.body.id as string;

    const msgService = app.locals.messageService as ReturnType<typeof createMessageService>;
    const m1 = await msgService.create({
      conversationId: convId,
      senderId: b.user.id,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: 'Hello before delete',
    });

    // Meta update (pin, archive, folder, lock)
    const metaRes = await request(app)
      .patch(`/api/conversations/${convId}/meta`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ pinned: true, archived: true, folder: 'Travel', locked: true });
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.pinnedAt).toBeTruthy();
    expect(metaRes.body.archived).toBe(true);
    expect(metaRes.body.folder).toBe('Travel');
    expect(metaRes.body.locked).toBe(true);

    // Delete for me hides message only for A, not B
    const delMeRes = await request(app)
      .delete(`/api/conversations/${convId}/messages/${m1.message.id}/for-me`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(delMeRes.status).toBe(204);
    const listA = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listA.body.messages).toHaveLength(0);
    const listB = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${b.token}`);
    expect(listB.body.messages).toHaveLength(1);

    // Delete chat (1:1) hides & clears only for A; B keeps chat
    const delChatRes = await request(app)
      .delete(`/api/conversations/${convId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(delChatRes.status).toBe(204);

    const convsA = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${a.token}`);
    expect(convsA.body.some((c: { id: string }) => c.id === convId)).toBe(false);

    const convsB = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${b.token}`);
    expect(convsB.body.some((c: { id: string }) => c.id === convId)).toBe(true);

    // New message from B automatically un-hides the chat for A with only the new message
    await msgService.create({
      conversationId: convId,
      senderId: b.user.id,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: 'Hello after delete',
    });
    const convsAAfter = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${a.token}`);
    expect(convsAAfter.body.some((c: { id: string }) => c.id === convId)).toBe(true);
    const msgsAAfter = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(msgsAAfter.body.messages).toHaveLength(1);
    expect(msgsAAfter.body.messages[0].text).toBe('Hello after delete');
  });

  it('handles collaborative checklists, view-once single open, reminders, and link preview SSRF guard', async () => {
    const fakePush = createFakePush();
    const emitted: Array<{ userId: string; event: string }> = [];
    const emitter = {
      ...createNoopEmitter(),
      toUser(userId: string, event: string) {
        emitted.push({ userId, event });
      },
    };
    const storage = createStorageService({ signingSecret: 'test-refresh-secret-12345' });
    const messageService = createMessageService({
      storage,
      emitter: emitter as never,
      pushService: fakePush.service,
    });
    const app = createApp({
      redis: redis as never,
      emitter: emitter as never,
      storage,
      pushService: fakePush.service,
      messageService,
      jwtAccessSecret: 'test-access-secret-12345',
      jwtRefreshSecret: 'test-refresh-secret-12345',
    });
    const suffix = (Date.now() + 1).toString().slice(-6);
    const a = await signup(app, `+919333${suffix}`, 'Ravi');
    const b = await signup(app, `+919444${suffix}`, 'Neha');

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ userId: b.user.id });
    const convId = convRes.body.id as string;

    // 1. Checklist create + toggle + add
    const chk = await messageService.create({
      conversationId: convId,
      senderId: a.user.id,
      clientId: crypto.randomUUID(),
      type: 'checklist',
      text: '',
      checklist: { title: 'Trip', items: ['Tickets', 'Charger'] },
    });
    const firstItemId = chk.message.checklist!.items[0]!.id;
    const toggled = await request(app)
      .post(`/api/conversations/${convId}/messages/${chk.message.id}/checklist`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ action: 'toggle', itemId: firstItemId });
    expect(toggled.status).toBe(200);
    expect(toggled.body.checklist.items[0].done).toBe(true);

    const added = await request(app)
      .post(`/api/conversations/${convId}/messages/${chk.message.id}/checklist`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ action: 'add', text: 'Snacks' });
    expect(added.status).toBe(200);
    expect(added.body.checklist.items).toHaveLength(3);

    // 2. View-once image redacts URL in list, allows one open, rejects second open with 410
    const vo = await messageService.create({
      conversationId: convId,
      senderId: a.user.id,
      clientId: crypto.randomUUID(),
      type: 'image',
      text: '',
      viewOnce: true,
      skipOwnerCheck: true,
      attachment: {
        key: `attachments/${a.user.id}/secret.png`,
        name: 'secret.png',
        size: 1200,
        mime: 'image/png',
      },
    });
    const listB = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${b.token}`);
    const voInList = listB.body.messages.find((m: { id: string }) => m.id === vo.message.id);
    expect(voInList.viewOnce).toBe(true);
    expect(voInList.viewOnceState).toBe('unopened');
    expect(voInList.attachment.url).toBe('');

    const open1 = await request(app)
      .post(`/api/conversations/${convId}/messages/${vo.message.id}/view-once`)
      .set('Authorization', `Bearer ${b.token}`);
    expect(open1.status).toBe(200);
    expect(open1.body.url).toBeTruthy();

    const open2 = await request(app)
      .post(`/api/conversations/${convId}/messages/${vo.message.id}/view-once`)
      .set('Authorization', `Bearer ${b.token}`);
    expect(open2.status).toBe(410);

    // 2b. Forwarding a view-once message is rejected
    const fwdVo = await request(app)
      .post(`/api/conversations/${convId}/messages/${vo.message.id}/forward`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ targetConversationIds: [convId] });
    expect(fwdVo.status).toBe(400);

    // 2c. Unrevealed whisper cannot be pinned, edited, or leaked via reminder preview or backup export
    const whisper = await messageService.create({
      conversationId: convId,
      senderId: a.user.id,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: 'TOP SECRET WHISPER',
      ephemeralTtlSec: 30,
    });
    const pinWhisper = await request(app)
      .patch(`/api/conversations/${convId}/pin`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ messageId: whisper.message.id });
    expect(pinWhisper.status).toBe(400);
    await expect(
      messageService.editMessage(a.user.id, convId, whisper.message.id, 'Edited secret'),
    ).rejects.toThrow();
    const wRem = await request(app)
      .post(`/api/conversations/${convId}/messages/${whisper.message.id}/remind`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ remindAt: new Date(Date.now() + 60_000).toISOString() });
    expect(wRem.status).toBe(201);
    expect(wRem.body.messagePreview).not.toContain('TOP SECRET WHISPER');
    const bkp = await request(app)
      .get('/api/users/me/backup/export')
      .set('Authorization', `Bearer ${b.token}`);
    expect(bkp.status).toBe(200);
    expect(JSON.stringify(bkp.body)).not.toContain('TOP SECRET WHISPER');

    // 3. Reminders create + list + due sweep
    const remAt = new Date(Date.now() + 60_000).toISOString();
    const remRes = await request(app)
      .post(`/api/conversations/${convId}/messages/${chk.message.id}/remind`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ remindAt: remAt, note: 'Check trip list' });
    expect(remRes.status).toBe(201);
    const listRem = await request(app)
      .get('/api/users/me/reminders')
      .set('Authorization', `Bearer ${a.token}`);
    expect(listRem.body).toHaveLength(1);
    const fired = await messageService.processDueReminders(new Date(Date.now() + 120_000));
    expect(fired).toBe(2);
    expect(emitted.some((e) => e.userId === a.user.id && e.event === 'reminder:due')).toBe(true);
    expect(fakePush.sent.some((s) => s.userId === a.user.id && s.payload.urgency === 'high')).toBe(true);
    expect(
      fakePush.sent
        .filter((s) => s.userId === b.user.id)
        .every((s) => !JSON.stringify(s.payload).includes('TOP SECRET WHISPER')),
    ).toBe(true);

    // 4. Link preview SSRF blocks private/localhost/IPv6 URLs and extracts valid OG metadata via DNS-pinned request
    const blocked = await request(app)
      .get('/api/link-preview?url=http://127.0.0.1:8080/secret')
      .set('Authorization', `Bearer ${a.token}`);
    expect(blocked.status).toBe(400);
    expect(isBlockedIp('[::1]')).toBe(true);
    expect(isBlockedIp('fe80::1')).toBe(true);
    expect(isBlockedIp('100.64.0.1')).toBe(true);
    expect(isBlockedIp('64:ff9b::127.0.0.1')).toBe(true);

    const dnsSpy = vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);
    const reqSpy = vi.spyOn(https, 'request').mockImplementation((...args: unknown[]) => {
      const cb = args.find((arg) => typeof arg === 'function') as
        | ((res: PassThrough & { statusCode: number; headers: Record<string, string> }) => void)
        | undefined;
      const reqStream = new PassThrough();
      const origEnd = reqStream.end.bind(reqStream);
      reqStream.end = ((...endArgs: unknown[]) => {
        const resStream = Object.assign(new PassThrough(), {
          statusCode: 200,
          headers: { 'content-type': 'text/html' },
        });
        process.nextTick(() => {
          cb?.(resStream);
          resStream.end(
            '<html><head><meta property="og:title" content="Example Site" /><meta property="og:description" content="Hello world" /></head></html>',
          );
        });
        return origEnd(...(endArgs as []));
      }) as typeof reqStream.end;
      return reqStream as unknown as ReturnType<typeof https.request>;
    });
    try {
      const okPrev = await request(app)
        .get('/api/link-preview?url=https://example.com/page')
        .set('Authorization', `Bearer ${a.token}`);
      expect(okPrev.status).toBe(200);
      expect(okPrev.body.title).toBe('Example Site');
      expect(okPrev.body.description).toBe('Hello world');
    } finally {
      dnsSpy.mockRestore();
      reqSpy.mockRestore();
    }
  });

  it('always invokes high-priority background call push even if callee appears online and handles HTTP reject + missed hook', async () => {
    const fakePush = createFakePush();
    const endedCalls: Array<{ callId: string; reason: string; missed: string[] }> = [];
    const emitter = createNoopEmitter();
    const presence = {
      ...createNoopPresence(),
      // Simulate stale online Socket.IO presence while app is actually backgrounded!
      isOnline: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, true])),
    };
    const messageService = createMessageService({ emitter });
    const callService = createCallService({
      emitter,
      messageService,
      presence,
      onCallInvite: async (call, recipientIds) => {
        for (const recipientId of recipientIds) {
          await fakePush.service.notifyUser(recipientId, {
            title: `Incoming ${call.kind} call`,
            body: 'Calling',
            url: `/chat/${call.conversationId}?incomingCall=${call.callId}`,
            tag: `call-${call.callId}`,
            urgency: 'high',
            callId: call.callId,
            kind: call.kind,
          });
        }
      },
      onCallEnded: (call, reason, missedRecipientIds) => {
        endedCalls.push({ callId: call.callId, reason, missed: missedRecipientIds });
      },
    });
    const app = createApp({
      redis: redis as never,
      emitter,
      presence,
      callService,
      messageService,
      pushService: fakePush.service,
      jwtAccessSecret: 'test-access-secret-12345',
      jwtRefreshSecret: 'test-refresh-secret-12345',
    });

    const suffix = (Date.now() + 2).toString().slice(-6);
    const a = await signup(app, `+919555${suffix}`, 'Caller');
    const b = await signup(app, `+919666${suffix}`, 'Callee');
    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ userId: b.user.id });
    const convId = convRes.body.id as string;

    // 1. Invite triggers push even though presence says online
    const inv = await callService.inviteOrJoin(a.user.id, convId, 'video');
    expect(inv.ok).toBe(true);
    if (!inv.ok) return;
    expect(fakePush.sent.some((s) => s.userId === b.user.id && s.payload.urgency === 'high')).toBe(true);

    // 2. Service Worker Dismiss endpoint rejects ringing call
    const rej = await request(app)
      .post(`/api/calls/${inv.call.callId}/reject`)
      .set('Authorization', `Bearer ${b.token}`);
    expect(rej.status).toBe(200);
    expect(await callService.getPendingIncomingForUser(b.user.id)).toHaveLength(0);

    // 3. HMAC reject-push rejects invalid tokens (401) and accepts valid signed token (200)
    const invPush = await callService.inviteOrJoin(a.user.id, convId, 'video');
    expect(invPush.ok).toBe(true);
    if (!invPush.ok) return;
    const badPushRej = await request(app)
      .post(`/api/calls/${invPush.call.callId}/reject-push`)
      .send({ userId: b.user.id, rejectToken: 'invalid.token' });
    expect(badPushRej.status).toBe(401);
    const validToken = signCallRejectToken(
      invPush.call.callId,
      b.user.id,
      'test-refresh-secret-12345',
      Math.floor(Date.now() / 1000) + 120,
    );
    const okPushRej = await request(app)
      .post(`/api/calls/${invPush.call.callId}/reject-push`)
      .send({ userId: b.user.id, rejectToken: validToken });
    expect(okPushRej.status).toBe(200);
    expect(await callService.getPendingIncomingForUser(b.user.id)).toHaveLength(0);

    // 4. Caller cancel before answer fires onCallEnded hook for missed notification replacement
    const inv2 = await callService.inviteOrJoin(a.user.id, convId, 'audio');
    expect(inv2.ok).toBe(true);
    if (!inv2.ok) return;
    await callService.leave(a.user.id, inv2.call.callId);
    expect(endedCalls.some((e) => e.callId === inv2.call.callId && e.missed.includes(b.user.id))).toBe(true);
  });
});
