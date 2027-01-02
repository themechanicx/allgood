import './setup.js';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ActiveCallDTO, ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import RedisMock from 'ioredis-mock';
import { io as createClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { createCallService } from '../src/modules/calls/call.service.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { runCleanup } from '../src/modules/demo/cleanup.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { User } from '../src/modules/users/user.model.js';
import { createSocketEmitter } from '../src/realtime/emitter.js';
import { registerRealtimeHandlers } from '../src/realtime/handlers/index.js';
import { closeIO, createIO } from '../src/realtime/io.js';
import { createPresenceService } from '../src/realtime/presence.js';
import type { AppServer, RealtimeEmitter } from '../src/realtime/types.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T>(socket: TestSocket, event: keyof ServerToClientEvents): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 5000);
    socket.once(event, (payload: unknown) => {
      clearTimeout(timer);
      resolve(payload as T);
    });
  });
}

describe('WebRTC calls, allgood? Rooms, and Web Push routes', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function boot() {
    const redis = new RedisMock();
    const accessSecret = 'test-access-secret-abcdef';
    const refreshSecret = 'test-refresh-secret-fedcba';
    const tokens = createTokenService({ accessSecret, refreshSecret, isProd: false });
    const presence = createPresenceService(redis);

    let socketEmitter: RealtimeEmitter | null = null;
    const emitter: RealtimeEmitter = {
      toUser: (u, e, ...a) => socketEmitter?.toUser(u, e, ...a),
      toConversation: (c, e, ...a) => socketEmitter?.toConversation(c, e, ...a),
      joinConversation: async (u, c) => {
        await socketEmitter?.joinConversation(u, c);
      },
      leaveConversation: async (u, c) => {
        await socketEmitter?.leaveConversation(u, c);
      },
    };
    const messageService = createMessageService({ emitter });
    const conversationService = createConversationService({ messageService, emitter, presence });
    const callService = createCallService({ redis, emitter, messageService, presence });

    const app = createApp({
      redis,
      emitter,
      presence,
      callService,
      conversationService,
      messageService,
      jwtAccessSecret: accessSecret,
      jwtRefreshSecret: refreshSecret,
      isProd: false,
      webOrigin: 'http://localhost:3000',
    });

    const httpServer = http.createServer(app);
    const io: AppServer = createIO(httpServer, {
      redis,
      tokenService: tokens,
      presence,
      conversationService,
      webOrigin: 'http://localhost:3000',
      onUserConnected: async (uid) => {
        for (const call of await callService.getPendingIncomingForUser(uid)) {
          emitter.toUser(uid, 'call:incoming', call);
        }
      },
      onUserOffline: (uid) => callService.handleUserDisconnect(uid),
      registerHandlers: registerRealtimeHandlers({ redis, messageService, callService }),
    });
    socketEmitter = createSocketEmitter(io);

    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}`;
    const sockets: TestSocket[] = [];

    cleanups.push(async () => {
      callService.stopAllTimers();
      for (const s of sockets) s.disconnect();
      await closeIO(io);
      await redis.quit();
    });

    const registerUser = async (name: string, email: string) => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name, email, password: 'password123' })
        .expect(201);
      return res.body as { user: { id: string; name: string }; accessToken: string };
    };

    const connectSocket = async (token: string): Promise<TestSocket> => {
      const s: TestSocket = createClient(url, { auth: { token }, transports: ['websocket'] });
      sockets.push(s);
      await new Promise<void>((resolve, reject) => {
        s.once('connect', () => resolve());
        s.once('connect_error', reject);
      });
      return s;
    };

    return { app, httpServer, registerUser, connectSocket };
  }

  it('supports 1:1 call signaling, 4-person group cap, and call history entries', async () => {
    const { app, registerUser, connectSocket } = await boot();
    const users = await Promise.all([
      registerUser('U1', 'u1@example.com'),
      registerUser('U2', 'u2@example.com'),
      registerUser('U3', 'u3@example.com'),
      registerUser('U4', 'u4@example.com'),
      registerUser('U5', 'u5@example.com'),
    ]);

    const iceRes = await request(app)
      .get('/api/calls/ice-servers')
      .set('Authorization', `Bearer ${users[0].accessToken}`)
      .expect(200);
    expect(Array.isArray(iceRes.body.iceServers)).toBe(true);
    expect(iceRes.body.iceServers.length).toBeGreaterThan(0);

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${users[0].accessToken}`)
      .send({ name: 'Call Crew', memberIds: users.slice(1).map((u) => u.user.id) })
      .expect(201);
    const convId = groupRes.body.id as string;

    const socks = await Promise.all(users.map((u) => connectSocket(u.accessToken)));
    await new Promise((r) => setTimeout(r, 100));

    const incomingP = waitForEvent<ActiveCallDTO>(socks[1], 'call:incoming');
    const invAck = await socks[0].timeout(3000).emitWithAck('call:invite', {
      conversationId: convId,
      kind: 'video',
    });
    expect(invAck?.ok).toBe(true);
    if (!invAck?.ok) throw new Error('expected ok');
    const callId = invAck.call.callId;
    expect(invAck.call.conversationType).toBe('group');
    expect(invAck.call.conversationName).toBe('Call Crew');
    expect(invAck.call.ringingTargets?.length).toBe(4);
    expect(invAck.call.ringingTargets?.every((t: { online: boolean }) => t.online)).toBe(true);
    await incomingP;

    // U2, U3, U4 join (reaching cap of 4) — each emits call:dismiss(answered) to actor's other devices
    for (const idx of [1, 2, 3]) {
      const dismissP = waitForEvent<{ callId: string; reason: string }>(socks[idx], 'call:dismiss');
      const ack = await socks[idx].timeout(3000).emitWithAck('call:accept', { callId });
      expect(ack?.ok).toBe(true);
      const dismissed = await dismissP;
      expect(dismissed.callId).toBe(callId);
      expect(dismissed.reason).toBe('answered');
    }

    // U5 is rejected with CALL_FULL
    const fullAck = await socks[4].timeout(3000).emitWithAck('call:accept', { callId });
    expect(fullAck?.ok).toBe(false);
    if (fullAck && !fullAck.ok) expect(fullAck.error).toBe('CALL_FULL');

    // Declining from U5 emits call:dismiss(declined) to U5's other devices
    const declineDismissP = waitForEvent<{ callId: string; reason: string }>(socks[4], 'call:dismiss');
    socks[4].emit('call:reject', { callId });
    const declineDismiss = await declineDismissP;
    expect(declineDismiss.callId).toBe(callId);
    expect(declineDismiss.reason).toBe('declined');

    // Verify call collab relay
    const collabP = waitForEvent<{ kind: string; payload: { text: string } }>(
      socks[1],
      'call:collab',
    );
    socks[0].emit('call:collab', {
      callId,
      kind: 'note',
      payload: { text: 'console.log(1)', language: 'ts' },
    });
    const collab = await collabP;
    expect(collab.kind).toBe('note');
    expect(collab.payload.text).toBe('console.log(1)');

    // End call until 1 left -> finalized and call history message persisted
    const endedP = waitForEvent<{ callId: string; reason: string }>(socks[0], 'call:ended');
    socks[3].emit('call:end', { callId });
    socks[2].emit('call:end', { callId });
    socks[1].emit('call:end', { callId });
    const ended = await endedP;
    expect(ended.callId).toBe(callId);
    expect(ended.reason).toBe('ended');

    await new Promise((r) => setTimeout(r, 80));
    const msgs = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${users[0].accessToken}`)
      .expect(200);
    expect(msgs.body.messages.some((m: { type: string }) => m.type === 'call')).toBe(true);
  });

  it('logs canceled calls distinctly, replays pending incoming calls on connect, and blocks calling bots', async () => {
    const { app, registerUser, connectSocket } = await boot();
    const alice = await registerUser('Alice', 'call-alice@example.com');
    const bob = await registerUser('Bob', 'call-bob@example.com');
    const botUser = await registerUser('Echo Bot', 'call-bot@example.com');

    const directRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ userId: bob.user.id })
      .expect(201);
    const directConvId = directRes.body.id as string;

    const botConvRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ userId: botUser.user.id })
      .expect(201);
    const botConvId = botConvRes.body.id as string;
    await User.updateOne({ _id: botUser.user.id }, { $set: { isBot: true } });

    const aliceSock = await connectSocket(alice.accessToken);
    await new Promise((r) => setTimeout(r, 80));

    // Direct call to bot is blocked cleanly
    const botAck = await aliceSock.timeout(3000).emitWithAck('call:invite', {
      conversationId: botConvId,
      kind: 'audio',
    });
    expect(botAck?.ok).toBe(false);
    if (botAck && !botAck.ok) expect(botAck.error).toBe('CANNOT_CALL_BOT');

    // Call offline Bob -> ringingTargets reports online: false
    const invAck = await aliceSock.timeout(3000).emitWithAck('call:invite', {
      conversationId: directConvId,
      kind: 'audio',
    });
    expect(invAck?.ok).toBe(true);
    if (!invAck?.ok) throw new Error('expected ok');
    expect(invAck.call.conversationName).toBe('Bob');
    expect(invAck.call.ringingTargets).toEqual([
      expect.objectContaining({ userId: bob.user.id, name: 'Bob', online: false }),
    ]);

    // GET /api/calls/incoming returns the ringing call for Bob
    const incomingApi = await request(app)
      .get('/api/calls/incoming')
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(200);
    expect(incomingApi.body.calls).toHaveLength(1);
    expect(incomingApi.body.calls[0].callId).toBe(invAck.call.callId);

    // Late-connecting Bob receives call:incoming immediately on connect
    const reconnectedBob = createClient(
      (aliceSock.io as unknown as { uri: string }).uri,
      { auth: { token: bob.accessToken }, transports: ['websocket'] },
    );
    const replayedOnReconnectP = waitForEvent<ActiveCallDTO>(reconnectedBob as TestSocket, 'call:incoming');
    try {
      const replayedCall = await replayedOnReconnectP;
      expect(replayedCall.callId).toBe(invAck.call.callId);

      // Caller cancels before answer -> reason 'canceled', persisted status 'canceled'
      const endedP = waitForEvent<{ callId: string; reason: string }>(aliceSock, 'call:ended');
      aliceSock.emit('call:end', { callId: invAck.call.callId });
      const ended = await endedP;
      expect(ended.reason).toBe('canceled');

      await new Promise((r) => setTimeout(r, 80));
      const msgs = await request(app)
        .get(`/api/conversations/${directConvId}/messages`)
        .set('Authorization', `Bearer ${alice.accessToken}`)
        .expect(200);
      const callMsg = msgs.body.messages.find((m: { type: string }) => m.type === 'call');
      expect(callMsg).toBeTruthy();
      expect(callMsg.callInfo.status).toBe('canceled');
      expect(callMsg.text).toBe('Canceled voice call');
    } finally {
      reconnectedBob.disconnect();
    }
  });

  it('creates zero-signup allgood? Rooms with passcode, guest join, cleanup, and push subscription routes', async () => {
    const { app, registerUser } = await boot();

    const created = await request(app)
      .post('/api/rooms')
      .send({ name: 'Sprint Sync', ttlHours: 1, passcode: '4321' })
      .expect(201);
    const code = created.body.room.code as string;
    expect(created.body.room.requiresPasscode).toBe(true);
    expect(created.body.accessToken).toBeTruthy();

    await request(app)
      .post(`/api/rooms/${code}/join`)
      .send({ displayName: 'Wrong Pass', passcode: '0000' })
      .expect(403);

    const joined = await request(app)
      .post(`/api/rooms/${code}/join`)
      .send({ displayName: 'Guest Riya', passcode: '4321' })
      .expect(200);
    expect(joined.body.user.isGuest).toBe(true);
    expect(joined.body.conversationId).toBe(created.body.conversation.id);

    // Push routes work gracefully without VAPID keys
    const alice = await registerUser('Alice', 'push@example.com');
    const vapid = await request(app).get('/api/push/vapid-public-key').expect(200);
    expect(vapid.body).toEqual({ enabled: false, publicKey: null });

    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({
        endpoint: 'https://push.example.com/sub/1',
        keys: { p256dh: 'abc123', auth: 'def456' },
      })
      .expect(200);

    const statusAfterSub = await request(app)
      .get('/api/push/status')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .expect(200);
    expect(statusAfterSub.body).toEqual({
      enabled: false,
      fcmEnabled: false,
      subscriptionCount: 1,
      fcmTokenCount: 0,
    });

    await request(app)
      .post('/api/push/fcm-token')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ token: 'fcm_test_token_1234567890_abcdef', platform: 'android' })
      .expect(200);

    const statusAfterFcm = await request(app)
      .get('/api/push/status')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .expect(200);
    expect(statusAfterFcm.body).toEqual({
      enabled: false,
      fcmEnabled: false,
      subscriptionCount: 1,
      fcmTokenCount: 1,
    });

    await request(app)
      .delete('/api/push/fcm-token')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ token: 'fcm_test_token_1234567890_abcdef' })
      .expect(200);

    const testPushRes = await request(app)
      .post('/api/push/test')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .expect(200);
    expect(testPushRes.body).toMatchObject({
      enabled: false,
      fcmEnabled: false,
      subscriptionCount: 1,
      fcmTokenCount: 0,
      sent: 0,
      fcmSent: 0,
      failed: 0,
    });

    await request(app)
      .delete('/api/push/subscribe')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ endpoint: 'https://push.example.com/sub/1' })
      .expect(200);

    const statusAfterDel = await request(app)
      .get('/api/push/status')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .expect(200);
    expect(statusAfterDel.body).toEqual({
      enabled: false,
      fcmEnabled: false,
      subscriptionCount: 0,
      fcmTokenCount: 0,
    });

    // Room cleanup deletes expired room & guest accounts
    const cleaned = await runCleanup(new Date(Date.now() + 2 * 60 * 60 * 1000));
    expect(cleaned.conversationsDeleted).toBeGreaterThanOrEqual(1);
    expect(cleaned.usersDeleted).toBeGreaterThanOrEqual(2);
  });

  it('Zero-Firebase native SSE stream authenticates with streamToken and receives live call alerts', async () => {
    const { app, httpServer, registerUser } = await boot();
    const alice = await registerUser('Stream Alice', 'stream-alice@example.com');
    const accessToken = alice.accessToken;

    await request(app).post('/api/push/native-stream-token').expect(401);
    const tokRes = await request(app)
      .post('/api/push/native-stream-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    const streamToken = tokRes.body.streamToken as string;
    expect(typeof streamToken).toBe('string');
    expect(streamToken.length).toBeGreaterThan(20);

    // Reject normal access tokens on /api/push/stream
    await request(app)
      .get('/api/push/stream')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);

    const addr = httpServer.address() as AddressInfo;
    const controller = new AbortController();
    const receivedEvent = new Promise<Record<string, string>>((resolve, reject) => {
      const timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Timed out waiting for SSE event'));
      }, 5000);
      void (async () => {
        const resp = await fetch(`http://127.0.0.1:${addr.port}/api/push/stream`, {
          headers: { Authorization: `Bearer ${streamToken}` },
          signal: controller.signal,
        });
        expect(resp.status).toBe(200);
        const reader = resp.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const match = /data:\s*(\{[^\n]+\})/.exec(buffer);
          if (match) {
            clearTimeout(timer);
            resolve(JSON.parse(match[1]!) as Record<string, string>);
            controller.abort();
            return;
          }
        }
      })().catch((err) => {
        if (err?.name !== 'AbortError') {
          clearTimeout(timer);
          reject(err);
        }
      });
    });

    // Give the SSE connection a moment to register, then trigger /api/push/test with VAPID/FCM disabled
    await new Promise((r) => setTimeout(r, 150));
    const pushTest = await request(app)
      .post('/api/push/test')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(pushTest.body.nativeSent).toBe(1);

    const payload = await receivedEvent;
    expect(payload.type).toBe('test');
    expect(payload.title).toBe('allgood? Test Alert');

    // Verify clearPendingCall suppresses replay on reconnect and emits call_dismiss to active streams.
    const pushService = app.locals.pushService as {
      notifyUser: (userId: string, p: Record<string, unknown>) => Promise<void>;
      clearPendingCall: (callId: string, userIds: string[]) => void;
      subscribeNativeStream: (
        userId: string,
        cb: (data: Record<string, string>) => void,
      ) => () => void;
    };
    const aliceId = alice.user.id;
    await pushService.notifyUser(aliceId, {
      type: 'call_invite',
      title: 'Incoming voice call',
      body: 'Calling...',
      url: '/chat/c1',
      callId: 'call-loop-test-1',
      callerName: 'Bob',
      conversationId: 'c1',
      kind: 'audio',
    });
    const events1: Array<Record<string, string>> = [];
    const unsub1 = pushService.subscribeNativeStream(aliceId, (d) => events1.push(d));
    expect(events1.some((e) => e.type === 'call_invite' && e.callId === 'call-loop-test-1')).toBe(true);
    pushService.clearPendingCall('call-loop-test-1', [aliceId]);
    expect(events1.some((e) => e.type === 'call_dismiss' && e.callId === 'call-loop-test-1')).toBe(true);
    unsub1();

    const events2: Array<Record<string, string>> = [];
    const unsub2 = pushService.subscribeNativeStream(aliceId, (d) => events2.push(d));
    expect(events2).toHaveLength(0);
    unsub2();
  });
});
