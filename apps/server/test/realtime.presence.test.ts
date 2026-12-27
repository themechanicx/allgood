import http from 'node:http';
import type { MessageDTO, ServerToClientEvents } from '@chat/shared';
import type { Redis } from 'ioredis';
import RedisMock from 'ioredis-mock';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { io as createClient, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { User } from '../src/modules/users/user.model.js';
import { createSocketEmitter } from '../src/realtime/emitter.js';
import { closeIO, createIO } from '../src/realtime/io.js';
import { createPresenceService } from '../src/realtime/presence.js';
import type { AppServer, PresenceService, RealtimeEmitter } from '../src/realtime/types.js';
import { TEST_JWT_ACCESS_SECRET, TEST_JWT_REFRESH_SECRET } from './setup.js';

type PresenceEvent = Parameters<ServerToClientEvents['presence']>[0];
type TestClientSocket = Socket<ServerToClientEvents>;

const WEB_ORIGIN = 'http://localhost:3000';

interface TestServerHarness {
  url: string;
  io: AppServer;
  httpServer: http.Server;
  redis: Redis;
  presence: ReturnType<typeof createPresenceService>;
  emitter: ReturnType<typeof createSocketEmitter>;
  tokenService: ReturnType<typeof createTokenService>;
  sockets: TestClientSocket[];
  connectClient: (token?: string) => TestClientSocket;
  cleanup: () => Promise<void>;
}

const activeHarnesses: TestServerHarness[] = [];

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const harness = activeHarnesses.pop()!;
    await harness.cleanup();
  }
});

interface CreateTestServerOptions {
  wrapPresence?: (base: ReturnType<typeof createPresenceService>) => PresenceService;
  getPeerUserIds?: (
    base: (userId: string) => Promise<string[]>,
    userId: string,
  ) => Promise<string[]>;
}

async function createTestServer(options: CreateTestServerOptions = {}): Promise<TestServerHarness> {
  const redis = new RedisMock();
  const basePresence = createPresenceService(redis);
  const presence = options.wrapPresence ? options.wrapPresence(basePresence) : basePresence;
  const messageService = createMessageService();
  const tokenService = createTokenService({
    accessSecret: TEST_JWT_ACCESS_SECRET,
    refreshSecret: TEST_JWT_REFRESH_SECRET,
    isProd: false,
  });

  const httpServer = http.createServer();
  let emitterRef: RealtimeEmitter | null = null;
  const emitterProxy: RealtimeEmitter = {
    toUser(userId, event, ...args) {
      emitterRef?.toUser(userId, event, ...args);
    },
    toConversation(conversationId, event, ...args) {
      emitterRef?.toConversation(conversationId, event, ...args);
    },
    async joinConversation(userIds, conversationId) {
      await emitterRef?.joinConversation(userIds, conversationId);
    },
    async leaveConversation(userId, conversationId) {
      await emitterRef?.leaveConversation(userId, conversationId);
    },
  };

  const baseConversationService = createConversationService({
    messageService,
    emitter: emitterProxy,
    presence,
  });
  const conversationService = options.getPeerUserIds
    ? {
        ...baseConversationService,
        getPeerUserIds: (userId: string) =>
          options.getPeerUserIds!(baseConversationService.getPeerUserIds, userId),
      }
    : baseConversationService;

  const io = createIO(httpServer, {
    redis,
    tokenService,
    presence,
    conversationService,
    webOrigin: WEB_ORIGIN,
  });

  const emitter = createSocketEmitter(io);
  emitterRef = emitter;

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(0, '127.0.0.1', () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const address = httpServer.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected TCP server address');
  }
  const url = `http://127.0.0.1:${address.port}`;
  const sockets: TestClientSocket[] = [];

  const connectClient = (token?: string): TestClientSocket => {
    const socket: TestClientSocket = createClient(url, {
      transports: ['websocket'],
      reconnection: false,
      autoConnect: true,
      auth: token === undefined ? {} : { token },
    });
    sockets.push(socket);
    return socket;
  };

  const cleanup = async () => {
    for (const socket of sockets) {
      socket.removeAllListeners();
      if (socket.connected || socket.active) {
        socket.disconnect();
      }
    }
    sockets.length = 0;
    await closeIO(io);
    redis.disconnect();
  };

  const harness: TestServerHarness = {
    url,
    io,
    httpServer,
    redis,
    presence: basePresence,
    emitter,
    tokenService,
    sockets,
    connectClient,
    cleanup,
  };
  activeHarnesses.push(harness);
  return harness;
}

async function createUser(email: string, name: string) {
  return User.create({
    email,
    name,
    passwordHash: 'hashed-password-placeholder',
    isDemo: false,
    isBot: false,
  });
}

function waitForConnect(socket: TestClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for socket connect')), 3000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForConnectError(socket: TestClientSocket): Promise<Error> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for connect_error')), 3000);
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      resolve(err);
    });
    socket.once('connect', () => {
      clearTimeout(timer);
      reject(new Error('Expected connect_error but socket connected'));
    });
  });
}

function waitForEvent<T>(socket: TestClientSocket, event: keyof ServerToClientEvents): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for event "${event}"`)),
      3000,
    );
    const handler = (payload: unknown) => {
      clearTimeout(timer);
      resolve(payload as T);
    };
    socket.once(event, handler as never);
  });
}

function waitForDisconnect(socket: TestClientSocket): Promise<void> {
  if (!socket.connected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for disconnect')), 3000);
    socket.once('disconnect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForNoEvent(
  predicate: () => boolean,
  durationMs = 150,
  description = 'unexpected event',
): Promise<void> {
  return new Promise((resolve, reject) => {
    const interval = setInterval(() => {
      if (predicate()) {
        clearInterval(interval);
        clearTimeout(timer);
        reject(new Error(`Received ${description}`));
      }
    }, 10);
    const timer = setTimeout(() => {
      clearInterval(interval);
      if (predicate()) {
        reject(new Error(`Received ${description}`));
      } else {
        resolve();
      }
    }, durationMs);
  });
}

function makeSampleMessage(conversationId: string, senderId: string, text: string): MessageDTO {
  return {
    id: new mongoose.Types.ObjectId().toString(),
    conversationId,
    senderId,
    type: 'text',
    text,
    clientId: '11111111-1111-4111-8111-111111111111',
    createdAt: new Date().toISOString(),
    deliveredTo: [],
  };
}

describe('realtime socket auth, presence, and room eviction', () => {
  it('rejects missing, invalid, expired, wrong-secret, and deleted-user tokens with UNAUTHORIZED', async () => {
    const harness = await createTestServer();
    const user = await createUser('alice@example.com', 'Alice');
    const userId = user._id.toString();

    const expiredToken = jwt.sign(
      { sub: userId, type: 'access' },
      TEST_JWT_ACCESS_SECRET,
      { algorithm: 'HS256', expiresIn: -10 },
    );
    const wrongSecretToken = jwt.sign(
      { sub: userId, type: 'access' },
      'different-access-secret-at-least-16',
      { algorithm: 'HS256', expiresIn: '15m' },
    );
    const deletedUserToken = harness.tokenService.signAccess(
      new mongoose.Types.ObjectId().toString(),
    );

    const cases: Array<{ label: string; token: string | undefined }> = [
      { label: 'missing token', token: undefined },
      { label: 'empty token', token: '' },
      { label: 'invalid token', token: 'not-a-jwt' },
      { label: 'expired token', token: expiredToken },
      { label: 'wrong-secret token', token: wrongSecretToken },
      { label: 'deleted user token', token: deletedUserToken },
    ];

    for (const testCase of cases) {
      const socket = harness.connectClient(testCase.token);
      const err = await waitForConnectError(socket);
      expect(err.message, testCase.label).toBe('UNAUTHORIZED');
    }
  });

  it('presence counts multiple sockets and scopes broadcasts to conversation peers', async () => {
    const harness = await createTestServer();
    const [alice, bob, carol] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
      createUser('carol@example.com', 'Carol'),
    ]);
    const aliceId = alice._id.toString();
    const bobId = bob._id.toString();
    const carolId = carol._id.toString();

    // Only Alice and Bob share a conversation; Carol is unrelated.
    const [first, second] = [aliceId, bobId].sort();
    await Conversation.create({
      type: 'direct',
      directKey: `${first}:${second}`,
      members: [
        { userId: alice._id, role: 'member', joinedAt: new Date() },
        { userId: bob._id, role: 'member', joinedAt: new Date() },
      ],
    });

    const bobPresence: PresenceEvent[] = [];
    const carolPresence: PresenceEvent[] = [];

    const bobSocket = harness.connectClient(harness.tokenService.signAccess(bobId));
    bobSocket.on('presence', (payload) => bobPresence.push(payload));

    const carolSocket = harness.connectClient(harness.tokenService.signAccess(carolId));
    carolSocket.on('presence', (payload) => carolPresence.push(payload));

    await Promise.all([waitForConnect(bobSocket), waitForConnect(carolSocket)]);
    await delay(50);

    // A opens 1st socket -> B receives online: true once
    const aliceOnlinePromise = waitForEvent<PresenceEvent>(bobSocket, 'presence');
    const aliceSocket1 = harness.connectClient(harness.tokenService.signAccess(aliceId));
    await waitForConnect(aliceSocket1);

    const onlineEvent = await aliceOnlinePromise;
    expect(onlineEvent).toEqual({
      userId: aliceId,
      online: true,
      lastSeen: null,
    });

    // A opens 2nd socket -> count becomes 2, B does NOT receive another online event
    const aliceSocket2 = harness.connectClient(harness.tokenService.signAccess(aliceId));
    await waitForConnect(aliceSocket2);

    await waitForNoEvent(
      () => bobPresence.length > 1,
      150,
      'duplicate online presence event for Bob',
    );
    expect(await harness.redis.hget('presence:counts', aliceId)).toBe('2');
    expect(await harness.presence.isOnline([aliceId, bobId, carolId])).toEqual({
      [aliceId]: true,
      [bobId]: true,
      [carolId]: true,
    });

    // A closes 1st socket -> B does NOT receive offline event
    const disconnect1 = waitForDisconnect(aliceSocket1);
    aliceSocket1.disconnect();
    await disconnect1;

    await waitForNoEvent(
      () => bobPresence.some((evt) => evt.userId === aliceId && evt.online === false),
      150,
      'premature offline presence event after closing 1 of 2 sockets',
    );
    expect(await harness.redis.hget('presence:counts', aliceId)).toBe('1');

    // A closes 2nd socket -> B receives offline event with ISO lastSeen matching MongoDB
    const aliceOfflinePromise = waitForEvent<PresenceEvent>(bobSocket, 'presence');
    const disconnect2 = waitForDisconnect(aliceSocket2);
    aliceSocket2.disconnect();
    await disconnect2;

    const offlineEvent = await aliceOfflinePromise;
    expect(offlineEvent.userId).toBe(aliceId);
    expect(offlineEvent.online).toBe(false);
    expect(typeof offlineEvent.lastSeen).toBe('string');
    expect(Number.isNaN(Date.parse(offlineEvent.lastSeen!))).toBe(false);

    const refreshedAlice = await User.findById(aliceId).lean();
    expect(refreshedAlice?.lastSeen?.toISOString()).toBe(offlineEvent.lastSeen);
    expect(await harness.redis.hget('presence:counts', aliceId)).toBeNull();

    // Carol (unrelated) never receives any presence event for Alice
    expect(carolPresence.filter((evt) => evt.userId === aliceId)).toEqual([]);

    // Repeated disconnect stays clamped at 0 and does not go negative
    expect(await harness.presence.disconnect(aliceId)).toBe(false);
    expect(await harness.redis.hget('presence:counts', aliceId)).toBeNull();
    expect(await harness.presence.isOnline([aliceId])).toEqual({ [aliceId]: false });
    expect(await harness.presence.isOnline([])).toEqual({});
  });

  it('emitter.leaveConversation evicts sockets from conv room so subsequent broadcasts skip them', async () => {
    const harness = await createTestServer();
    const [alice, bob] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
    ]);
    const aliceId = alice._id.toString();
    const bobId = bob._id.toString();

    const conv = await Conversation.create({
      type: 'group',
      name: 'Room Eviction Test',
      members: [
        { userId: alice._id, role: 'admin', joinedAt: new Date() },
        { userId: bob._id, role: 'member', joinedAt: new Date() },
      ],
    });
    const convId = conv._id.toString();

    const aliceSocket = harness.connectClient(harness.tokenService.signAccess(aliceId));
    const bobSocket = harness.connectClient(harness.tokenService.signAccess(bobId));
    const aliceMessages: MessageDTO[] = [];
    const bobMessages: MessageDTO[] = [];

    aliceSocket.on('message:new', (msg) => aliceMessages.push(msg));
    bobSocket.on('message:new', (msg) => bobMessages.push(msg));

    await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);

    // Wait until both sockets finish async room joins on the server
    await delay(100);

    // Before eviction: both Alice and Bob receive message:new
    const firstMsg = makeSampleMessage(convId, bobId, 'before leave');
    const aliceFirstPromise = waitForEvent<MessageDTO>(aliceSocket, 'message:new');
    const bobFirstPromise = waitForEvent<MessageDTO>(bobSocket, 'message:new');
    harness.emitter.toConversation(convId, 'message:new', firstMsg);
    expect((await aliceFirstPromise).text).toBe('before leave');
    expect((await bobFirstPromise).text).toBe('before leave');

    // Evict Alice from conv:<convId>
    await harness.emitter.leaveConversation(aliceId, convId);

    // After eviction: Bob receives message:new, Alice does NOT
    const secondMsg = makeSampleMessage(convId, bobId, 'after leave');
    const bobSecondPromise = waitForEvent<MessageDTO>(bobSocket, 'message:new');
    harness.emitter.toConversation(convId, 'message:new', secondMsg);
    expect((await bobSecondPromise).text).toBe('after leave');

    await waitForNoEvent(
      () => aliceMessages.some((msg) => msg.text === 'after leave'),
      150,
      'message:new delivered to evicted user Alice',
    );
    expect(aliceMessages).toHaveLength(1);
    expect(bobMessages).toHaveLength(2);
  });

  it('disconnects socket and cleans up presence when getPeerUserIds rejects during init', async () => {
    let calls = 0;
    const harness = await createTestServer({
      getPeerUserIds: async (base, userId) => {
        calls += 1;
        if (calls === 1) {
          throw new Error('peer lookup failed');
        }
        return base(userId);
      },
    });
    const alice = await createUser('alice@example.com', 'Alice');
    const aliceId = alice._id.toString();

    const aliceSocket = harness.connectClient(harness.tokenService.signAccess(aliceId));
    const disconnectedPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Expected socket to be disconnected on init failure')),
        1000,
      );
      aliceSocket.once('disconnect', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    await waitForConnect(aliceSocket);
    await disconnectedPromise;

    expect(aliceSocket.connected).toBe(false);
    await delay(50);
    expect(await harness.redis.hget('presence:counts', aliceId)).toBeNull();
    expect(await harness.presence.isOnline([aliceId])).toEqual({ [aliceId]: false });
  });

  it('closeIO waits for in-flight presence cleanup to settle before resolving', async () => {
    let cleanupStarted = false;
    let cleanupFinished = false;
    let releaseCleanup!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });

    const harness = await createTestServer({
      wrapPresence: (base) => ({
        connect: (userId) => base.connect(userId),
        disconnect: (userId) => base.disconnect(userId),
        isOnline: (userIds) => base.isOnline(userIds),
        disconnectWithTimestamp: async (userId) => {
          cleanupStarted = true;
          await gate;
          const result = await base.disconnectWithTimestamp(userId);
          cleanupFinished = true;
          return result;
        },
      }),
    });

    try {
      const alice = await createUser('alice@example.com', 'Alice');
      const aliceId = alice._id.toString();
      const aliceSocket = harness.connectClient(harness.tokenService.signAccess(aliceId));
      await waitForConnect(aliceSocket);

      // Wait until server init finishes counting Alice online.
      for (let i = 0; i < 50; i += 1) {
        if ((await harness.redis.hget('presence:counts', aliceId)) === '1') {
          break;
        }
        await delay(10);
      }
      expect(await harness.redis.hget('presence:counts', aliceId)).toBe('1');

      let closeResolved = false;
      const closePromise = closeIO(harness.io).then(() => {
        closeResolved = true;
      });

      for (let i = 0; i < 50 && !cleanupStarted; i += 1) {
        await delay(10);
      }
      expect(cleanupStarted).toBe(true);

      await delay(100);
      expect(closeResolved).toBe(false);
      expect(cleanupFinished).toBe(false);

      releaseCleanup();
      await closePromise;

      expect(closeResolved).toBe(true);
      expect(cleanupFinished).toBe(true);
      expect(await harness.redis.hget('presence:counts', aliceId)).toBeNull();
    } finally {
      releaseCleanup();
    }
  });
});
