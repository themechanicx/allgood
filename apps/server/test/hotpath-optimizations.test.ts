import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import RedisMock from 'ioredis-mock';
import { MongoMemoryServer } from 'mongodb-memory-server';
import pino from 'pino';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as webpush from 'web-push';

const { mockSendNotification } = vi.hoisted(() => ({
  mockSendNotification: vi.fn().mockResolvedValue({ statusCode: 201, body: '', headers: {} }),
}));
vi.mock('web-push', async (importOriginal) => {
  const actual = await importOriginal<typeof import('web-push')>();
  return {
    ...actual,
    sendNotification: mockSendNotification,
  };
});
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/db.js';
import { acquireRedisLease } from '../src/lib/resilience.js';
import { createStorageService } from '../src/lib/storage.js';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { createCallService } from '../src/modules/calls/call.service.js';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { Message } from '../src/modules/messages/message.model.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { createPushService } from '../src/modules/push/push.service.js';
import { User } from '../src/modules/users/user.model.js';
import { createSocketEmitter } from '../src/realtime/emitter.js';
import { registerRealtimeHandlers } from '../src/realtime/handlers/index.js';
import { closeIO, createIO } from '../src/realtime/io.js';
import { createPresenceService } from '../src/realtime/presence.js';
import type { RealtimeEmitter } from '../src/realtime/types.js';

const ACCESS_SECRET = 'hotpath-access-secret-1234567890';
const REFRESH_SECRET = 'hotpath-refresh-secret-1234567890';

let mongo: MongoMemoryServer;
let redis: InstanceType<typeof RedisMock>;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri());
  redis = new RedisMock();
}, 60_000);

afterAll(async () => {
  await redis?.quit();
  await disconnectDb();
  await mongo?.stop();
});

beforeEach(async () => {
  await redis.flushall();
});

async function signup(app: ReturnType<typeof createApp>, email: string, name: string) {
  const res = await request(app).post('/api/auth/register').send({
    email,
    name,
    password: 'StrongPassword!123',
    dpdpConsentAccepted: true,
    ageConfirmed18Plus: true,
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    user: res.body.user as { id: string; name: string },
  };
}

function connectSocket(url: string, token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const sock = ioClient(url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    const timer = setTimeout(() => {
      sock.disconnect();
      reject(new Error('Socket connect timeout'));
    }, 5_000);
    sock.once('connect', () => {
      clearTimeout(timer);
      resolve(sock);
    });
    sock.once('connect_error', (err) => {
      clearTimeout(timer);
      sock.disconnect();
      reject(err);
    });
  });
}

describe('Stage 6.5 Phase 1 hot-path optimizations regression tests', () => {
  it('handles call lifecycle with pipelined Redis state, accurate presence, blocking, and exact-once cleanup', async () => {
    const logger = pino({ level: 'silent' });
    const presence = createPresenceService(redis as never);
    const storage = createStorageService({ signingSecret: REFRESH_SECRET });
    const emitted: Array<{ userId: string; event: string; payload: unknown }> = [];
    const emitter: RealtimeEmitter = {
      toUser(userId, event, payload) {
        emitted.push({ userId, event, payload });
      },
      toConversation() {},
      async joinConversation() {},
      async leaveConversation() {},
    };
    const messageService = createMessageService({ storage, emitter });
    const callService = createCallService({
      redis: redis as never,
      emitter,
      messageService,
      presence,
      storage,
    });
    const app = createApp({
      redis: redis as never,
      emitter,
      presence,
      storage,
      callService,
      messageService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    const suffix = Date.now().toString(36);
    const alice = await signup(app, `call-a-${suffix}@example.test`, 'Alice');
    const bob = await signup(app, `call-b-${suffix}@example.test`, 'Bob');

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.user.id });
    expect([200, 201]).toContain(convRes.status);
    const convId = convRes.body.id as string;

    // Mark Bob online in Redis presence
    await presence.connect(bob.user.id);

    // 1. Invite populates actor participant + ringingTargets with accurate online presence
    const inv = await callService.inviteOrJoin(alice.user.id, convId, 'video');
    expect(inv.ok).toBe(true);
    if (!inv.ok) return;
    const callId = inv.call.callId;
    expect(inv.call.participants[0]?.userId).toBe(alice.user.id);
    expect(inv.call.participants[0]?.name).toBe('Alice');
    expect(inv.call.ringingTargets?.find((t) => t.userId === bob.user.id)?.online).toBe(true);

    // Verify pipelined Redis state was written properly
    expect(await redis.get(`call:conv:${convId}`)).toBe(callId);
    expect(await redis.get(`call:data:${callId}`)).not.toBeNull();
    expect(await redis.sismember(`call:user:${alice.user.id}`, callId)).toBe(1);
    expect(await redis.sismember(`call:pending:${bob.user.id}`, callId)).toBe(1);
    expect(await redis.zscore('call:ring_deadlines', callId)).not.toBeNull();

    // 2. Accept clears pending invite + ring deadline atomically
    const acc = await callService.acceptOrJoin(bob.user.id, callId);
    expect(acc.ok).toBe(true);
    expect(await redis.sismember(`call:pending:${bob.user.id}`, callId)).toBe(0);
    expect(await redis.zscore('call:ring_deadlines', callId)).toBeNull();
    expect(await redis.sismember(`call:user:${bob.user.id}`, callId)).toBe(1);

    // 3. Concurrent leave from both participants yields exactly 1 call history message & clears Redis keys
    await Promise.all([
      callService.leave(alice.user.id, callId),
      callService.leave(bob.user.id, callId),
    ]);
    expect(await Message.countDocuments({ conversationId: convId, type: 'call' })).toBe(1);
    expect(await redis.get(`call:conv:${convId}`)).toBeNull();
    expect(await redis.get(`call:data:${callId}`)).toBeNull();

    // 4. Blocking enforced on both inviteOrJoin and acceptOrJoin
    const blockRes = await request(app)
      .post(`/api/users/me/blocks/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(blockRes.status).toBe(200);

    const blockedInv = await callService.inviteOrJoin(alice.user.id, convId, 'audio');
    expect(blockedInv).toEqual({ ok: false, error: 'BLOCKED' });

    // Unblock -> invite -> block -> acceptOrJoin must reject with BLOCKED
    await request(app)
      .delete(`/api/users/me/blocks/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    const inv2 = await callService.inviteOrJoin(alice.user.id, convId, 'audio');
    expect(inv2.ok).toBe(true);
    if (!inv2.ok) return;

    await request(app)
      .post(`/api/users/me/blocks/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    const blockedAcc = await callService.acceptOrJoin(bob.user.id, inv2.call.callId);
    expect(blockedAcc).toEqual({ ok: false, error: 'BLOCKED' });

    callService.stopAllTimers();
    await presence.cleanupInstance();
  });

  it('folds markedUnread clearing, skips starred lookup on create, prevents duplicate clientId fanout, and enforces blocking on message:send', async () => {
    const logger = pino({ level: 'silent' });
    const presence = createPresenceService(redis as never);
    const storage = createStorageService({ signingSecret: REFRESH_SECRET });
    const tokenService = createTokenService({
      accessSecret: ACCESS_SECRET,
      refreshSecret: REFRESH_SECRET,
      isProd: false,
    });
    let socketEmitter: RealtimeEmitter | null = null;
    const emitter: RealtimeEmitter = {
      toUser(userId, event, ...args) {
        socketEmitter?.toUser(userId, event, ...args);
      },
      toConversation(conversationId, event, ...args) {
        socketEmitter?.toConversation(conversationId, event, ...args);
      },
      async joinConversation(userIds, conversationId) {
        await socketEmitter?.joinConversation(userIds, conversationId);
      },
      async leaveConversation(userId, conversationId) {
        await socketEmitter?.leaveConversation(userId, conversationId);
      },
    };
    const messageService = createMessageService({ storage, emitter });
    const conversationService = createConversationService({
      messageService,
      emitter,
      presence,
      storage,
    });
    const app = createApp({
      redis: redis as never,
      emitter,
      presence,
      storage,
      conversationService,
      messageService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    const httpServer = http.createServer(app);
    const io = createIO(httpServer, {
      redis: redis as never,
      tokenService,
      presence,
      conversationService,
      webOrigin: 'http://localhost:3000',
      logger,
      registerHandlers: registerRealtimeHandlers({
        redis: redis as never,
        messageService,
        logger,
      }),
    });
    socketEmitter = createSocketEmitter(io);

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (httpServer.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}`;

    let sockA: ClientSocket | null = null;
    let sockB: ClientSocket | null = null;
    try {
      const suffix = `${Date.now().toString(36)}-msg`;
      const alice = await signup(app, `msg-a-${suffix}@example.test`, 'Alice');
      const bob = await signup(app, `msg-b-${suffix}@example.test`, 'Bob');

      const convRes = await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: bob.user.id });
      expect([200, 201]).toContain(convRes.status);
      const convId = convRes.body.id as string;

      // Mark Alice's member row as markedUnread: true and Bob's as true
      await Conversation.updateOne(
        { _id: convId },
        { $set: { 'members.$[].markedUnread': true } },
      );

      sockA = await connectSocket(url, alice.token);
      sockB = await connectSocket(url, bob.token);

      let receivedCount = 0;
      const clientId = crypto.randomUUID();
      sockB.on('message:new', (msg: { clientId?: string }) => {
        if (msg?.clientId === clientId) receivedCount += 1;
      });

      const userFindSpy = vi.spyOn(User, 'findById');
      try {
        const ack1 = await new Promise<{ ok: boolean; message?: { starredByMe?: boolean } }>((resolve) => {
          sockA!.emit(
            'message:send',
            { conversationId: convId, clientId, text: 'hello folded update' },
            resolve,
          );
        });
        expect(ack1.ok).toBe(true);
        expect(ack1.message?.starredByMe).toBeFalsy();
        // Verify skipStarredLookup bypassed User.findById(..., { starredMessageIds: 1 })
        const starredLookupCalls = userFindSpy.mock.calls.filter(
          ([, projection]) =>
            typeof projection === 'object' &&
            projection !== null &&
            'starredMessageIds' in (projection as Record<string, unknown>),
        );
        expect(starredLookupCalls).toHaveLength(0);

        // Duplicate clientId must NOT create a second DB message or rebroadcast message:new
        const ack2 = await new Promise<{ ok: boolean }>((resolve) => {
          sockA!.emit(
            'message:send',
            { conversationId: convId, clientId, text: 'hello folded update' },
            resolve,
          );
        });
        expect(ack2.ok).toBe(true);
      } finally {
        userFindSpy.mockRestore();
      }

      await new Promise((r) => setTimeout(r, 120));
      expect(receivedCount).toBe(1);
      expect(await Message.countDocuments({ conversationId: convId, clientId })).toBe(1);

      // Sender's markedUnread cleared atomically; recipient's untouched
      const convAfter = await Conversation.findById(convId).lean();
      const aliceMember = convAfter?.members.find((m) => m.userId.toString() === alice.user.id);
      const bobMember = convAfter?.members.find((m) => m.userId.toString() === bob.user.id);
      expect(aliceMember?.markedUnread).toBe(false);
      expect(bobMember?.markedUnread).toBe(true);

      // Blocking enforced on socket message:send
      await request(app)
        .post(`/api/users/me/blocks/${bob.user.id}`)
        .set('Authorization', `Bearer ${alice.token}`)
        .expect(200);
      const blockedAck = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        sockA!.emit(
          'message:send',
          { conversationId: convId, clientId: crypto.randomUUID(), text: 'should be blocked' },
          resolve,
        );
      });
      expect(blockedAck).toEqual({ ok: false, error: 'BLOCKED' });
    } finally {
      sockA?.disconnect();
      sockB?.disconnect();
      await closeIO(io);
      await presence.cleanupInstance();
    }
  });

  it('skips MongoDB User.findById on zero-Firebase notifyUser SSE delivery while keeping sendTestPush counts accurate', async () => {
    const logger = pino({ level: 'silent' });
    const pushService = createPushService({
      redis: redis as never,
      instanceId: 'push-opt-1',
      logger,
    });
    const app = createApp({
      redis: redis as never,
      pushService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    try {
      const user = await signup(app, `sse-opt-${Date.now().toString(36)}@example.test`, 'SseUser');
      await pushService.saveSubscription(user.user.id, {
        endpoint: 'https://push.example.com/sub-1',
        keys: { p256dh: 'test-p256dh-key', auth: 'test-auth-key' },
      });

      const received: Array<Record<string, string>> = [];
      const unsub = pushService.subscribeNativeStream(user.user.id, (data) => received.push(data));

      const findSpy = vi.spyOn(User, 'findById');
      try {
        await pushService.notifyUser(user.user.id, {
          type: 'message',
          title: 'Zero DB',
          body: 'Delivered directly over native SSE',
          url: '/chat/1',
        });
        expect(findSpy).not.toHaveBeenCalled();
        expect(received.some((e) => e.body === 'Delivered directly over native SSE')).toBe(true);
      } finally {
        findSpy.mockRestore();
      }

      // sendTestPush must STILL query subscription/token counts from MongoDB
      const testRes = await pushService.sendTestPush(user.user.id);
      expect(testRes.enabled).toBe(false);
      expect(testRes.subscriptionCount).toBe(1);
      expect(testRes.nativeSent).toBe(1);

      unsub();
    } finally {
      await pushService.close?.();
    }
  });

  it('degrades gracefully on transient Redis errors without unhandled rejections', async () => {
    const brokenRedis = {
      set: vi.fn().mockRejectedValue(new Error('ECONNRESET')),
      hget: vi.fn().mockRejectedValue(new Error('ECONNRESET')),
      publish: vi.fn().mockRejectedValue(new Error('ECONNRESET')),
      hincrby: vi.fn().mockRejectedValue(new Error('ECONNRESET')),
      eval: vi.fn().mockRejectedValue(new Error('ECONNRESET')),
    };

    expect(await acquireRedisLease(brokenRedis as never, 'sweep:test', 1000)).toBe(false);

    const pushService = createPushService({
      redis: brokenRedis as never,
      logger: pino({ level: 'silent' }),
    });
    await expect(
      pushService.notifyUser('507f1f77bcf86cd799439011', {
        type: 'message',
        title: 'Fault tolerant',
        body: 'Should not throw',
        url: '/chat/1',
      }),
    ).resolves.toBeUndefined();
    await pushService.close?.();
  });

  it('exposes non-sensitive instanceId header and runtime field on health endpoints', async () => {
    const app1 = createApp({
      redis: redis as never,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });
    const app2 = createApp({
      redis: redis as never,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    const h1 = await request(app1).get('/api/health').expect(200);
    expect(h1.body).toEqual({ ok: true });
    const id1 = h1.headers['x-allgood-instance'] as string;
    expect(id1).toMatch(/^[0-9a-f]{8}$/);

    const r1 = await request(app1).get('/api/health/ready').expect(200);
    expect(r1.headers['x-allgood-instance']).toBe(id1);
    expect(r1.body.runtime.instanceId).toBe(id1);

    const h2 = await request(app2).get('/api/health').expect(200);
    const id2 = h2.headers['x-allgood-instance'] as string;
    expect(id2).toMatch(/^[0-9a-f]{8}$/);
    expect(id2).not.toBe(id1);

    // Verify /api/status also returns X-AllGood-Instance & runtime.instanceId
    const s1 = await request(app1).get('/api/status').expect(200);
    expect(s1.headers['x-allgood-instance']).toBe(id1);
    expect(s1.body.runtime.instanceId).toBe(id1);

    // Verify degraded /api/health/ready (503 when redis.ping rejects) still exposes instanceId telemetry
    const downRedis = Object.assign(Object.create(redis), {
      ping: vi.fn().mockRejectedValue(new Error('redis unreachable')),
    });
    const degradedApp = createApp({
      redis: downRedis as never,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
      instanceId: 'deadbeef',
    });
    const degRes = await request(degradedApp).get('/api/health/ready').expect(503);
    expect(degRes.headers['x-allgood-instance']).toBe('deadbeef');
    expect(degRes.body.runtime.instanceId).toBe('deadbeef');
    expect(degRes.body.ok).toBe(false);
    expect(degRes.body.status).toBe('degraded');
  });

  it('rolls back call state on Redis pipeline partial failures and still finalizes cleanly on delete errors', async () => {
    const logger = pino({ level: 'silent' });
    const presence = createPresenceService(redis as never);
    const storage = createStorageService({ signingSecret: REFRESH_SECRET });
    const emitted: Array<{ userId: string; event: string; payload: unknown }> = [];
    const emitter: RealtimeEmitter = {
      toUser(userId, event, payload) {
        emitted.push({ userId, event, payload });
      },
      toConversation() {},
      async joinConversation() {},
      async leaveConversation() {},
    };
    const messageService = createMessageService({ storage, emitter });

    let failNextPipelineError: Error | null = null;
    const origPipeline = redis.pipeline.bind(redis);
    const wrappedRedis = new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop === 'pipeline') {
          return (...args: unknown[]) => {
            const pipe = origPipeline(...(args as []));
            const origExec = pipe.exec.bind(pipe);
            pipe.exec = async () => {
              const results = await origExec();
              if (failNextPipelineError) {
                const err = failNextPipelineError;
                failNextPipelineError = null;
                if (results && results.length > 0) {
                  results[results.length - 1] = [err, null];
                  return results;
                }
                return [[err, null]];
              }
              return results;
            };
            return pipe;
          };
        }
        const val = Reflect.get(target, prop, receiver);
        return typeof val === 'function' ? val.bind(target) : val;
      },
    });

    const callService = createCallService({
      redis: wrappedRedis as never,
      emitter,
      messageService,
      presence,
      storage,
    });
    const app = createApp({
      redis: redis as never,
      emitter,
      presence,
      storage,
      callService,
      messageService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    try {
      const suffix = `${Date.now().toString(36)}-pipe`;
      const alice = await signup(app, `pipe-a-${suffix}@example.test`, 'Alice');
      const bob = await signup(app, `pipe-b-${suffix}@example.test`, 'Bob');
      const convRes = await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: bob.user.id });
      expect([200, 201]).toContain(convRes.status);
      const convId = convRes.body.id as string;

      // 1. Partial failure during persistNewCallState must roll back call:conv + call:data and emit no call:incoming
      failNextPipelineError = new Error('READONLY You cannot write against a read only replica');
      await expect(callService.inviteOrJoin(alice.user.id, convId, 'audio')).rejects.toThrow(
        /READONLY/,
      );
      expect(emitted.filter((e) => e.event === 'call:incoming')).toHaveLength(0);
      expect(await redis.get(`call:conv:${convId}`)).toBeNull();
      expect(await redis.keys('call:data:*')).toHaveLength(0);

      // Recovery: immediate retry succeeds cleanly
      const inv = await callService.inviteOrJoin(alice.user.id, convId, 'audio');
      expect(inv.ok).toBe(true);
      if (!inv.ok) return;
      const callId = inv.call.callId;
      emitted.length = 0;

      // 2. Partial failure during persistAcceptedCallState must reject without emitting joined/dismiss or corrupting call:data
      const dataBeforeAccept = await redis.get(`call:data:${callId}`);
      failNextPipelineError = new Error('READONLY accept failure');
      await expect(callService.acceptOrJoin(bob.user.id, callId)).rejects.toThrow(/READONLY/);
      expect(emitted.filter((e) => e.event === 'call:participant-joined')).toHaveLength(0);
      expect(emitted.filter((e) => e.event === 'call:dismiss')).toHaveLength(0);
      expect(await redis.get(`call:data:${callId}`)).toBe(dataBeforeAccept);

      // Retry accept succeeds
      const acc = await callService.acceptOrJoin(bob.user.id, callId);
      expect(acc.ok).toBe(true);
      emitted.length = 0;

      // 3. Partial failure in deleteCallRecord during leave must still emit call:ended and persist 1 history message
      failNextPipelineError = new Error('ECONNRESET');
      await expect(callService.leave(alice.user.id, callId)).resolves.toBeUndefined();
      expect(emitted.some((e) => e.event === 'call:ended')).toBe(true);
      expect(await Message.countDocuments({ conversationId: convId, type: 'call' })).toBe(1);
      expect(await redis.get(`call:conv:${convId}`)).toBeNull();
      expect(await redis.get(`call:data:${callId}`)).toBeNull();
    } finally {
      callService.stopAllTimers();
      await presence.cleanupInstance();
    }
  });

  it('converges safely under concurrent invite, accept, leave, and expired ring sweep races', async () => {
    const logger = pino({ level: 'silent' });
    const presence = createPresenceService(redis as never);
    const storage = createStorageService({ signingSecret: REFRESH_SECRET });
    const emitter: RealtimeEmitter = {
      toUser() {},
      toConversation() {},
      async joinConversation() {},
      async leaveConversation() {},
    };
    const messageService = createMessageService({ storage, emitter });
    const callService = createCallService({
      redis: redis as never,
      emitter,
      messageService,
      presence,
      storage,
    });
    const app = createApp({
      redis: redis as never,
      emitter,
      presence,
      storage,
      callService,
      messageService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    try {
      const suffix = `${Date.now().toString(36)}-race`;
      const alice = await signup(app, `race-a-${suffix}@example.test`, 'Alice');
      const bob = await signup(app, `race-b-${suffix}@example.test`, 'Bob');
      const convRes = await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: bob.user.id });
      expect([200, 201]).toContain(convRes.status);
      const convId = convRes.body.id as string;

      // 1. Simultaneous inviteOrJoin from both peers must converge to a single shared callId
      const [invA, invB] = await Promise.all([
        callService.inviteOrJoin(alice.user.id, convId, 'audio'),
        callService.inviteOrJoin(bob.user.id, convId, 'audio'),
      ]);
      expect(invA.ok).toBe(true);
      expect(invB.ok).toBe(true);
      if (!invA.ok || !invB.ok) return;
      expect(invA.call.callId).toBe(invB.call.callId);
      const joinedFlags = [invA.joinedExisting, invB.joinedExisting].sort();
      expect(joinedFlags).toEqual([false, true]);
      const sharedCallId = invA.call.callId;
      const active = await callService.getActiveForConversation(convId);
      expect(active?.participants.map((p) => p.userId).sort()).toEqual(
        [alice.user.id, bob.user.id].sort(),
      );

      // Clean up first call
      await callService.leave(alice.user.id, sharedCallId);
      expect(await Message.countDocuments({ conversationId: convId, type: 'call' })).toBe(1);
      expect(await redis.get(`call:conv:${convId}`)).toBeNull();

      // 2. Simultaneous acceptOrJoin + leave + expired ring sweep finalizes at most once with zero orphaned keys
      const inv2 = await callService.inviteOrJoin(alice.user.id, convId, 'audio');
      expect(inv2.ok).toBe(true);
      if (!inv2.ok) return;
      const callId2 = inv2.call.callId;
      await redis.zadd('call:ring_deadlines', Date.now() - 10_000, callId2);

      await Promise.all([
        callService.acceptOrJoin(bob.user.id, callId2),
        callService.leave(alice.user.id, callId2),
        callService.sweepExpiredRings(),
      ]);

      const callHistoryCount = await Message.countDocuments({
        conversationId: convId,
        type: 'call',
      });
      // First call = 1; second call produces exactly 1 history entry (total = 2)
      expect(callHistoryCount).toBe(2);
      expect(await redis.get(`call:conv:${convId}`)).toBeNull();
      expect(await redis.get(`call:data:${callId2}`)).toBeNull();
      expect(await redis.zscore('call:ring_deadlines', callId2)).toBeNull();
    } finally {
      callService.stopAllTimers();
      await presence.cleanupInstance();
    }
  });

  it('preserves markedUnread clearing and monotonic lastMessage.id under out-of-order concurrent message creation', async () => {
    const logger = pino({ level: 'silent' });
    const storage = createStorageService({ signingSecret: REFRESH_SECRET });
    const emitter: RealtimeEmitter = {
      toUser() {},
      toConversation() {},
      async joinConversation() {},
      async leaveConversation() {},
    };
    const messageService = createMessageService({ storage, emitter });
    const app = createApp({
      redis: redis as never,
      emitter,
      storage,
      messageService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    const suffix = `${Date.now().toString(36)}-ooo`;
    const alice = await signup(app, `ooo-a-${suffix}@example.test`, 'Alice');
    const bob = await signup(app, `ooo-b-${suffix}@example.test`, 'Bob');
    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.user.id });
    expect([200, 201]).toContain(convRes.status);
    const convId = convRes.body.id as string;

    // Set both members markedUnread: true
    await Conversation.updateOne(
      { _id: convId },
      { $set: { 'members.$[].markedUnread': true } },
    );

    // Force msg1's Conversation.updateOne to wait until msg2 (higher _id) finishes updating lastMessage.id
    let releaseMsg1!: () => void;
    const msg1Gate = new Promise<void>((resolve) => {
      releaseMsg1 = resolve;
    });
    let msg1UpdateStarted!: () => void;
    const msg1StartedPromise = new Promise<void>((resolve) => {
      msg1UpdateStarted = resolve;
    });

    const origUpdateOne = Conversation.updateOne.bind(Conversation);
    let interceptedFirstLastMsgUpdate = false;
    const updateSpy = vi.spyOn(Conversation, 'updateOne').mockImplementation(((
      filter: unknown,
      update: unknown,
      options: unknown,
    ) => {
      const f = filter as Record<string, unknown>;
      if (!interceptedFirstLastMsgUpdate && '$or' in f) {
        interceptedFirstLastMsgUpdate = true;
        msg1UpdateStarted();
        return msg1Gate.then(() =>
          origUpdateOne(filter as never, update as never, options as never),
        ) as unknown as ReturnType<typeof Conversation.updateOne>;
      }
      return origUpdateOne(filter as never, update as never, options as never);
    }) as typeof Conversation.updateOne);

    let msg2Id = '';
    try {
      const p1 = messageService.create({
        conversationId: convId,
        senderId: alice.user.id,
        clientId: crypto.randomUUID(),
        text: 'older-msg-1',
        type: 'text',
      });
      await msg1StartedPromise;

      const msg2 = await messageService.create({
        conversationId: convId,
        senderId: bob.user.id,
        clientId: crypto.randomUUID(),
        text: 'newer-msg-2',
        type: 'text',
      });
      msg2Id = msg2.message.id;

      // Now release msg1's stale update (matchedCount === 0 on the lastMessage.id <= _id filter)
      releaseMsg1();
      await p1;
    } finally {
      updateSpy.mockRestore();
    }

    const convAfterOoo = await Conversation.findById(convId).lean();
    expect(convAfterOoo?.lastMessage?.id?.toString()).toBe(msg2Id);
    expect(
      convAfterOoo?.members.find((m) => m.userId.toString() === alice.user.id)?.markedUnread,
    ).toBe(false);
    expect(
      convAfterOoo?.members.find((m) => m.userId.toString() === bob.user.id)?.markedUnread,
    ).toBe(false);

    // Mixed-sender burst: lastMessage.id stays max _id and every sender's markedUnread is cleared
    await Conversation.updateOne(
      { _id: convId },
      { $set: { 'members.$[].markedUnread': true } },
    );
    const created = await Promise.all([
      messageService.create({
        conversationId: convId,
        senderId: alice.user.id,
        clientId: crypto.randomUUID(),
        text: 'burst-1',
        type: 'text',
      }),
      messageService.create({
        conversationId: convId,
        senderId: bob.user.id,
        clientId: crypto.randomUUID(),
        text: 'burst-2',
        type: 'text',
      }),
      messageService.create({
        conversationId: convId,
        senderId: alice.user.id,
        clientId: crypto.randomUUID(),
        text: 'burst-3',
        type: 'text',
      }),
      messageService.create({
        conversationId: convId,
        senderId: bob.user.id,
        clientId: crypto.randomUUID(),
        text: 'burst-4',
        type: 'text',
      }),
      messageService.create({
        conversationId: convId,
        senderId: alice.user.id,
        clientId: crypto.randomUUID(),
        text: 'burst-5',
        type: 'text',
      }),
    ]);
    const maxId = created
      .map((r) => r.message.id)
      .sort()
      .at(-1);
    const convAfterBurst = await Conversation.findById(convId).lean();
    expect(convAfterBurst?.lastMessage?.id?.toString()).toBe(maxId);
    expect(convAfterBurst?.members.every((m) => m.markedUnread === false)).toBe(true);
  });

  it('delivers both native SSE and Web Push when Web Push is enabled (skipDbLookupWhenDisabled never suppresses enabled providers)', async () => {
    const logger = pino({ level: 'silent' });
    const vapidKeys = webpush.generateVAPIDKeys();
    mockSendNotification.mockClear();

    const pushService = createPushService({
      publicKey: vapidKeys.publicKey,
      privateKey: vapidKeys.privateKey,
      subject: 'mailto:audit@example.test',
      redis: redis as never,
      instanceId: 'push-on-1',
      logger,
    });
    const app = createApp({
      redis: redis as never,
      pushService,
      logger,
      jwtAccessSecret: ACCESS_SECRET,
      jwtRefreshSecret: REFRESH_SECRET,
      isProd: false,
    });

    try {
      expect(pushService.enabled).toBe(true);
      const user = await signup(app, `sse-on-${Date.now().toString(36)}@example.test`, 'WebPushUser');
      await pushService.saveSubscription(user.user.id, {
        endpoint: 'https://push.example.com/enabled-sub-1',
        keys: { p256dh: 'test-p256dh-enabled', auth: 'test-auth-enabled' },
      });

      const received: Array<Record<string, string>> = [];
      const unsub = pushService.subscribeNativeStream(user.user.id, (data) => received.push(data));

      const findSpy = vi.spyOn(User, 'findById');
      try {
        await pushService.notifyUser(user.user.id, {
          type: 'message',
          title: 'Dual delivery',
          body: 'Both SSE and Web Push must fire',
          url: '/chat/enabled',
        });
        expect(findSpy).toHaveBeenCalledTimes(1);
        expect(mockSendNotification).toHaveBeenCalledTimes(1);
        expect(received.some((e) => e.body === 'Both SSE and Web Push must fire')).toBe(true);
      } finally {
        findSpy.mockRestore();
      }
      unsub();
    } finally {
      await pushService.close?.();
    }
  });
});
