import './setup.js';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import RedisMock from 'ioredis-mock';
import { io as createClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { createCallService } from '../src/modules/calls/call.service.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { createSocketEmitter } from '../src/realtime/emitter.js';
import { registerRealtimeHandlers } from '../src/realtime/handlers/index.js';
import { closeIO, createIO } from '../src/realtime/io.js';
import { createPresenceService } from '../src/realtime/presence.js';
import type { AppServer, RealtimeEmitter } from '../src/realtime/types.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

describe('Milestone 1: sessions, blocks, reports, forwarding, privacy, rich messages', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function boot() {
    const redis = new RedisMock();
    const accessSecret = 'm1-test-access-secret-1234';
    const refreshSecret = 'm1-test-refresh-secret-5678';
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
    const callService = createCallService({ emitter, messageService, presence });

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
      registerHandlers: registerRealtimeHandlers({ redis, messageService, callService }),
    });
    socketEmitter = createSocketEmitter(io);

    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    const sockets: TestSocket[] = [];

    cleanups.push(async () => {
      callService.stopAllTimers();
      for (const s of sockets) s.disconnect();
      await closeIO(io);
      await redis.quit();
    });

    const registerAgent = async (name: string, email: string, ua: string) => {
      const agent = request.agent(app);
      const res = await agent
        .post('/api/auth/register')
        .set('User-Agent', ua)
        .send({ name, email, password: 'password123' })
        .expect(201);
      return { agent, user: res.body.user as { id: string; name: string }, token: res.body.accessToken as string };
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

    return { app, registerAgent, connectSocket };
  }

  it('manages multi-device sessions and revokes other devices', async () => {
    const { app, registerAgent } = await boot();
    const first = await registerAgent('Alice', 'sess@example.com', 'Mozilla/5.0 Chrome/120.0 Windows NT');

    const secondAgent = request.agent(app);
    await secondAgent
      .post('/api/auth/login')
      .set('User-Agent', 'Mozilla/5.0 Safari/605.1 iPhone')
      .send({ email: 'sess@example.com', password: 'password123' })
      .expect(200);

    const listRes = await first.agent
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${first.token}`)
      .expect(200);
    expect(listRes.body).toHaveLength(2);
    expect(listRes.body.some((s: { current: boolean }) => s.current)).toBe(true);
    expect(listRes.body.some((s: { deviceLabel: string }) => s.deviceLabel.includes('Windows'))).toBe(true);
    expect(listRes.body.some((s: { deviceLabel: string }) => s.deviceLabel.includes('iOS'))).toBe(true);

    const revokeRes = await first.agent
      .delete('/api/auth/sessions')
      .set('Authorization', `Bearer ${first.token}`)
      .expect(200);
    expect(revokeRes.body.revokedCount).toBe(1);

    const afterRes = await first.agent
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${first.token}`)
      .expect(200);
    expect(afterRes.body).toHaveLength(1);
    expect(afterRes.body[0].current).toBe(true);
  });

  it('supports rich message types, forwarding, mark unread, privacy, blocks, and reports', async () => {
    const { app, registerAgent, connectSocket } = await boot();
    const alice = await registerAgent('Alice', 'm1a@example.com', 'Chrome/120 Windows');
    const bob = await registerAgent('Bob', 'm1b@example.com', 'Chrome/120 Android');
    const carol = await registerAgent('Carol', 'm1c@example.com', 'Safari/605 iPhone');

    // Bio + privacy settings
    const patchRes = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ bio: 'Building allgood?', privacy: { showLastSeen: 'nobody', sendReadReceipts: false } })
      .expect(200);
    expect(patchRes.body.bio).toBe('Building allgood?');
    expect(patchRes.body.privacy.showLastSeen).toBe('nobody');

    const abRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.user.id })
      .expect(201);
    const abId = abRes.body.id as string;

    const acRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: carol.user.id })
      .expect(201);
    const acId = acRes.body.id as string;

    // Peer with showLastSeen: 'nobody' hides lastSeen & online status
    const bobMember = abRes.body.members.find((m: { user: { id: string } }) => m.user.id === bob.user.id);
    expect(bobMember.user.lastSeen).toBeNull();
    expect(bobMember.user.online).toBe(false);

    // Mark unread toggle
    const unreadRes = await request(app)
      .patch(`/api/conversations/${abId}/unread`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ unread: true })
      .expect(200);
    expect(unreadRes.body.markedUnread).toBe(true);

    // Send location, contact, and sticker messages
    const aliceSock = await connectSocket(alice.token);
    const bobSock = await connectSocket(bob.token);
    await new Promise((r) => setTimeout(r, 80));

    const locAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: abId,
      clientId: crypto.randomUUID(),
      type: 'location',
      location: { latitude: 26.1445, longitude: 91.7362, label: 'Guwahati' },
    });
    expect(locAck?.ok).toBe(true);
    if (!locAck?.ok) throw new Error('expected location ok');
    expect(locAck.message.location?.label).toBe('Guwahati');

    const stickerAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: abId,
      clientId: crypto.randomUUID(),
      type: 'sticker',
      sticker: { packId: 'reactions', stickerId: 'wave', emoji: '👋', label: 'Hey' },
    });
    expect(stickerAck?.ok).toBe(true);

    // Forward location message to Carol
    const fwdRes = await request(app)
      .post(`/api/conversations/${abId}/messages/${locAck.message.id}/forward`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ targetConversationIds: [acId] })
      .expect(201);
    expect(fwdRes.body.messages[0].forwarded).toBe(true);
    expect(fwdRes.body.messages[0].location.label).toBe('Guwahati');

    // Privacy sendReadReceipts: false suppresses broadcast to Alice
    let sawRead = false;
    aliceSock.once('message:read', () => {
      sawRead = true;
    });
    bobSock.emit('message:read', { conversationId: abId, messageId: locAck.message.id });
    await new Promise((r) => setTimeout(r, 120));
    expect(sawRead).toBe(false);

    // Reports API
    const reportRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ targetType: 'message', targetId: locAck.message.id, reason: 'spam', details: 'Test report' })
      .expect(201);
    expect(reportRes.body.status).toBe('open');
    const mineRes = await request(app)
      .get('/api/reports/mine')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    expect(mineRes.body).toHaveLength(1);

    // Block enforcement: messages, calls, and forwards blocked
    await request(app)
      .post(`/api/users/me/blocks/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);

    const blocksList = await request(app)
      .get('/api/users/me/blocks')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    expect(blocksList.body).toHaveLength(1);

    const blockedMsgAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: abId,
      clientId: crypto.randomUUID(),
      text: 'should fail',
    });
    expect(blockedMsgAck?.ok).toBe(false);
    if (blockedMsgAck && !blockedMsgAck.ok) expect(blockedMsgAck.error).toBe('BLOCKED');

    const blockedCallAck = await aliceSock.timeout(3000).emitWithAck('call:invite', {
      conversationId: abId,
      kind: 'audio',
    });
    expect(blockedCallAck?.ok).toBe(false);
    if (blockedCallAck && !blockedCallAck.ok) expect(blockedCallAck.error).toBe('BLOCKED');

    // Unblock restores messaging
    await request(app)
      .delete(`/api/users/me/blocks/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    const unblockedAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: abId,
      clientId: crypto.randomUUID(),
      text: 'back again',
    });
    expect(unblockedAck?.ok).toBe(true);
  });
});
