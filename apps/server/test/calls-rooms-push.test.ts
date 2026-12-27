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

describe('WebRTC calls, Relay Rooms, and Web Push routes', () => {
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
    const callService = createCallService({ emitter, messageService });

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

    return { app, registerUser, connectSocket };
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
    await incomingP;

    // U2, U3, U4 join (reaching cap of 4)
    for (const idx of [1, 2, 3]) {
      const ack = await socks[idx].timeout(3000).emitWithAck('call:accept', { callId });
      expect(ack?.ok).toBe(true);
    }

    // U5 is rejected with CALL_FULL
    const fullAck = await socks[4].timeout(3000).emitWithAck('call:accept', { callId });
    expect(fullAck?.ok).toBe(false);
    if (fullAck && !fullAck.ok) expect(fullAck.error).toBe('CALL_FULL');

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

  it('creates zero-signup Relay Rooms with passcode, guest join, cleanup, and push subscription routes', async () => {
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
    await request(app)
      .delete('/api/push/subscribe')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ endpoint: 'https://push.example.com/sub/1' })
      .expect(200);

    // Room cleanup deletes expired room & guest accounts
    const cleaned = await runCleanup(new Date(Date.now() + 2 * 60 * 60 * 1000));
    expect(cleaned.conversationsDeleted).toBeGreaterThanOrEqual(1);
    expect(cleaned.usersDeleted).toBeGreaterThanOrEqual(2);
  });
});
