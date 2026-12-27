import './setup.js';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import type { ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import RedisMock from 'ioredis-mock';
import { io as createClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { createSocketEmitter } from '../src/realtime/emitter.js';
import { registerRealtimeHandlers } from '../src/realtime/handlers/index.js';
import { closeIO, createIO } from '../src/realtime/io.js';
import { createPresenceService } from '../src/realtime/presence.js';
import { createStorageService } from '../src/lib/storage.js';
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

describe('Uploads, rich messaging, polls, whisper & scheduled messages', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function boot() {
    const redis = new RedisMock();
    const accessSecret = 'test-access-secret-123456';
    const refreshSecret = 'test-refresh-secret-654321';
    const tokens = createTokenService({ accessSecret, refreshSecret, isProd: false });
    const presence = createPresenceService(redis);
    const storage = createStorageService({ signingSecret: refreshSecret });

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
    const messageService = createMessageService({ storage, emitter });
    const conversationService = createConversationService({
      messageService,
      emitter,
      presence,
      storage,
    });
    const app = createApp({
      redis,
      emitter,
      presence,
      storage,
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
      registerHandlers: registerRealtimeHandlers({ redis, messageService }),
    });
    socketEmitter = createSocketEmitter(io);

    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}`;
    const sockets: TestSocket[] = [];

    cleanups.push(async () => {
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
      const s: TestSocket = createClient(url, {
        auth: { token },
        transports: ['websocket'],
      });
      sockets.push(s);
      await new Promise<void>((resolve, reject) => {
        s.once('connect', () => resolve());
        s.once('connect_error', reject);
      });
      return s;
    };

    return { app, messageService, registerUser, connectSocket };
  }

  it('handles local HMAC uploads, rejects unsafe MIME & key hijacking, and supports rich messages', async () => {
    const { app, messageService, registerUser, connectSocket } = await boot();
    const alice = await registerUser('Alice', 'alice@example.com');
    const bob = await registerUser('Bob', 'bob@example.com');

    // Reject SVG uploads (XSS risk)
    await request(app)
      .post('/api/uploads/presign')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ kind: 'attachment', fileName: 'evil.svg', mime: 'image/svg+xml', size: 120 })
      .expect(400);

    // Valid PNG presign + PUT + GET
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const presign = await request(app)
      .post('/api/uploads/presign')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ kind: 'attachment', fileName: 'shot.png', mime: 'image/png', size: pngBytes.length })
      .expect(200);

    expect(presign.body.storageMode).toBe('local');
    await request(app)
      .put(presign.body.uploadUrl)
      .set('Content-Type', 'image/png')
      .send(pngBytes)
      .expect(200);

    const fetched = await request(app).get(presign.body.downloadUrl).expect(200);
    expect(fetched.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(fetched.body).equals(pngBytes)).toBe(true);

    // Create direct conversation
    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ userId: bob.user.id })
      .expect(201);
    const convId = convRes.body.id as string;

    const aliceSock = await connectSocket(alice.accessToken);
    const bobSock = await connectSocket(bob.accessToken);
    // Allow socket initialization room joins
    await new Promise((r) => setTimeout(r, 80));

    // Bob cannot hijack Alice's upload key
    const hijackAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      type: 'image',
      text: '',
      attachment: { key: presign.body.key, name: 'shot.png', size: pngBytes.length, mime: 'image/png' },
    });
    expect(hijackAck.ok).toBe(true);
    if (!hijackAck.ok) throw new Error('expected ok');
    const imgMsgId = hijackAck.message.id;
    expect(hijackAck.message.attachment?.url).toContain('/api/uploads/local/');

    const bobHijack = await bobSock.timeout(3000).emitWithAck('message:send', {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      type: 'image',
      text: '',
      attachment: { key: presign.body.key, name: 'shot.png', size: pngBytes.length, mime: 'image/png' },
    });
    expect(bobHijack.ok).toBe(false);

    // Reaction + reply + edit + poll + whisper
    const reactUpdatedP = waitForEvent<{ reactions: Array<{ emoji: string; userIds: string[] }> }>(
      aliceSock,
      'message:updated',
    );
    await bobSock.timeout(3000).emitWithAck('message:react', {
      conversationId: convId,
      messageId: imgMsgId,
      emoji: '❤️',
    });
    const reactUpdated = await reactUpdatedP;
    expect(reactUpdated.reactions[0]?.emoji).toBe('❤️');

    const textAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: 'Initial msg',
      replyToId: imgMsgId,
      silent: true,
    });
    expect(textAck.ok).toBe(true);
    if (!textAck.ok) throw new Error('expected ok');
    expect(textAck.message.replyTo?.id).toBe(imgMsgId);
    expect(textAck.message.silent).toBe(true);

    const editAck = await aliceSock.timeout(3000).emitWithAck('message:edit', {
      conversationId: convId,
      messageId: textAck.message.id,
      text: 'Edited msg',
    });
    expect(editAck?.ok).toBe(true);
    if (editAck?.ok) expect(editAck.message?.text).toBe('Edited msg');

    // Star & search
    await request(app)
      .post(`/api/conversations/${convId}/messages/${textAck.message.id}/star`)
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .expect(200);
    const starred = await request(app)
      .get('/api/users/me/starred')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .expect(200);
    expect(starred.body).toHaveLength(1);

    const searched = await request(app)
      .get(`/api/conversations/${convId}/messages?q=Edited`)
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(200);
    expect(searched.body.messages).toHaveLength(1);

    // Poll vote
    const pollAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      type: 'poll',
      text: '',
      poll: { question: 'Lunch?', options: ['Tacos', 'Pizza'], allowMultiple: false },
    });
    expect(pollAck.ok).toBe(true);
    if (!pollAck.ok) throw new Error('expected ok');
    const optId = pollAck.message.poll!.options[0]!.id;
    const voteAck = await bobSock.timeout(3000).emitWithAck('poll:vote', {
      conversationId: convId,
      messageId: pollAck.message.id,
      optionId: optId,
    });
    expect(voteAck?.ok).toBe(true);
    if (voteAck?.ok) expect(voteAck.message?.poll?.options[0]?.voterIds).toContain(bob.user.id);

    // Whisper reveal & burn
    const whisperAck = await aliceSock.timeout(3000).emitWithAck('message:send', {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: 'secret-otp-42',
      ephemeralTtlSec: 30,
    });
    expect(whisperAck.ok).toBe(true);
    if (!whisperAck.ok) throw new Error('expected ok');
    expect(whisperAck.message.ephemeral?.expiresAt).toBeNull();

    const revealed = await bobSock.timeout(3000).emitWithAck('message:reveal', {
      conversationId: convId,
      messageId: whisperAck.message.id,
    });
    expect(revealed?.ok).toBe(true);
    expect(revealed?.ok && revealed.message?.ephemeral?.expiresAt).toBeTruthy();

    const burnedP = waitForEvent<{ messageId: string }>(aliceSock, 'message:burned');
    const burnedCount = await messageService.burnExpiredEphemerals(
      new Date(Date.now() + 60_000),
    );
    expect(burnedCount).toBe(1);
    const burnedEv = await burnedP;
    expect(burnedEv.messageId).toBe(whisperAck.message.id);

    // Scheduled message delivery
    const schedRes = await request(app)
      .post(`/api/conversations/${convId}/scheduled`)
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ text: 'Future ping', scheduledFor: new Date(Date.now() + 60_000).toISOString() })
      .expect(201);
    expect(schedRes.body.status).toBe('pending');
    const sentScheduled = await messageService.processDueScheduled(new Date(Date.now() + 120_000));
    expect(sentScheduled).toBe(1);
  });
});
