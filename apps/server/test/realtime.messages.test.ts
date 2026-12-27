import crypto from 'node:crypto';
import http from 'node:http';
import type {
  ClientToServerEvents,
  MessageDTO,
  SendMessageAckResult,
  ServerToClientEvents,
} from '@chat/shared';
import type { Redis } from 'ioredis';
import RedisMock from 'ioredis-mock';
import mongoose from 'mongoose';
import { io as createClient, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { Message } from '../src/modules/messages/message.model.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { User } from '../src/modules/users/user.model.js';
import { createSocketEmitter } from '../src/realtime/emitter.js';
import {
  registerRealtimeHandlers,
  registerTypingHandlers,
  type TypingTimerEntry,
} from '../src/realtime/handlers/index.js';
import { closeIO, createIO } from '../src/realtime/io.js';
import { createPresenceService } from '../src/realtime/presence.js';
import type { AppServer, RealtimeEmitter } from '../src/realtime/types.js';
import { TEST_JWT_ACCESS_SECRET, TEST_JWT_REFRESH_SECRET } from './setup.js';

type DeliveredEvent = Parameters<ServerToClientEvents['message:delivered']>[0];
type ReadEvent = Parameters<ServerToClientEvents['message:read']>[0];
type TypingEvent = Parameters<ServerToClientEvents['typing']>[0];
type TestClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const WEB_ORIGIN = 'http://localhost:3000';

interface TestServerHarness {
  url: string;
  io: AppServer;
  redis: Redis;
  messageService: ReturnType<typeof createMessageService>;
  tokenService: ReturnType<typeof createTokenService>;
  connectClient: (userId: string) => TestClientSocket;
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
  onMessage?: (conversationId: string, message: MessageDTO) => void | Promise<void>;
  typingTimeoutMs?: number;
  registerHandlers?: Parameters<typeof createIO>[1]['registerHandlers'];
  conversationServiceOverride?: (
    base: ReturnType<typeof createConversationService>,
  ) => ReturnType<typeof createConversationService>;
}

async function createTestServer(options: CreateTestServerOptions = {}): Promise<TestServerHarness> {
  const redis = new RedisMock();
  const presence = createPresenceService(redis);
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
  const conversationService = options.conversationServiceOverride
    ? options.conversationServiceOverride(baseConversationService)
    : baseConversationService;

  const io = createIO(httpServer, {
    redis,
    tokenService,
    presence,
    conversationService,
    webOrigin: WEB_ORIGIN,
    registerHandlers:
      options.registerHandlers ??
      registerRealtimeHandlers({
        redis,
        messageService,
        onMessage: options.onMessage,
        typingTimeoutMs: options.typingTimeoutMs,
      }),
  });

  emitterRef = createSocketEmitter(io);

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

  const connectClient = (userId: string): TestClientSocket => {
    const socket: TestClientSocket = createClient(url, {
      transports: ['websocket'],
      reconnection: false,
      autoConnect: true,
      auth: { token: tokenService.signAccess(userId) },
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
    redis,
    messageService,
    tokenService,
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

async function createDirectConversation(a: mongoose.Types.ObjectId, b: mongoose.Types.ObjectId) {
  const [first, second] = [a.toString(), b.toString()].sort();
  return Conversation.create({
    type: 'direct',
    directKey: `${first}:${second}`,
    members: [
      { userId: a, role: 'member', joinedAt: new Date() },
      { userId: b, role: 'member', joinedAt: new Date() },
    ],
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

function waitForEvent<T>(
  socket: TestClientSocket,
  event: keyof ServerToClientEvents,
  timeoutMs = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for event "${event}"`)),
      timeoutMs,
    );
    const handler = (payload: unknown) => {
      clearTimeout(timer);
      resolve(payload as T);
    };
    socket.once(event, handler as never);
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

function emitSendMessage(
  socket: TestClientSocket,
  payload: { conversationId: string; clientId: string; text: string },
): Promise<SendMessageAckResult> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for message:send ack')), 3000);
    socket.emit('message:send', payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

describe('realtime messaging, receipts, and typing', () => {
  it('delivers message:new to members and returns ack with real Mongo ID', async () => {
    const harness = await createTestServer();
    const [alice, bob] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
    ]);
    const conv = await createDirectConversation(alice._id, bob._id);
    const convId = conv._id.toString();

    const aliceSocket = harness.connectClient(alice._id.toString());
    const bobSocket = harness.connectClient(bob._id.toString());
    await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);
    await delay(100);

    const clientId = crypto.randomUUID();
    const aliceNewPromise = waitForEvent<MessageDTO>(aliceSocket, 'message:new');
    const bobNewPromise = waitForEvent<MessageDTO>(bobSocket, 'message:new');

    const ack = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId,
      text: '  Hello Bob!  ',
    });

    expect(ack.ok).toBe(true);
    if (!ack.ok) throw new Error('Expected ok ack');

    expect(mongoose.isValidObjectId(ack.message.id)).toBe(true);
    expect(ack.message.conversationId).toBe(convId);
    expect(ack.message.senderId).toBe(alice._id.toString());
    expect(ack.message.clientId).toBe(clientId);
    expect(ack.message.text).toBe('Hello Bob!');
    expect(ack.message.type).toBe('text');
    expect(ack.message.deliveredTo).toEqual([]);

    const [aliceMsg, bobMsg] = await Promise.all([aliceNewPromise, bobNewPromise]);
    expect(bobMsg).toEqual(ack.message);
    expect(aliceMsg).toEqual(ack.message);

    const dbMsg = await Message.findById(ack.message.id).lean();
    expect(dbMsg?.text).toBe('Hello Bob!');
    const updatedConv = await Conversation.findById(convId).lean();
    expect(updatedConv?.lastMessage?.id.toString()).toBe(ack.message.id);
  });

  it('send is idempotent on clientId (1 DB row, 1 broadcast, both acks return same id)', async () => {
    const onMessage = vi.fn();
    const harness = await createTestServer({ onMessage });
    const [alice, bob] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
    ]);
    const conv = await createDirectConversation(alice._id, bob._id);
    const convId = conv._id.toString();

    const aliceSocket = harness.connectClient(alice._id.toString());
    const bobSocket = harness.connectClient(bob._id.toString());
    await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);
    await delay(100);

    const bobMessages: MessageDTO[] = [];
    bobSocket.on('message:new', (msg) => bobMessages.push(msg));

    const clientId = crypto.randomUUID();
    const firstAck = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId,
      text: 'Once only',
    });
    const secondAck = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId,
      text: 'Once only',
    });

    expect(firstAck.ok).toBe(true);
    expect(secondAck.ok).toBe(true);
    if (!firstAck.ok || !secondAck.ok) throw new Error('Expected ok acks');
    expect(secondAck.message.id).toBe(firstAck.message.id);

    await waitForNoEvent(() => bobMessages.length > 1, 150, 'duplicate message:new broadcast');
    expect(bobMessages).toHaveLength(1);
    expect(await Message.countDocuments({ conversationId: conv._id })).toBe(1);

    await delay(20);
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledWith(convId, firstAck.message);
  });

  it('does not break sending when onMessage hook rejects', async () => {
    const onMessage = vi.fn(async () => {
      throw new Error('bot boom');
    });
    const harness = await createTestServer({ onMessage });
    const [alice, bob] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
    ]);
    const conv = await createDirectConversation(alice._id, bob._id);
    const convId = conv._id.toString();

    const aliceSocket = harness.connectClient(alice._id.toString());
    const bobSocket = harness.connectClient(bob._id.toString());
    await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);
    await delay(100);

    const bobNewPromise = waitForEvent<MessageDTO>(bobSocket, 'message:new');
    const ack = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      text: 'Still delivered',
    });

    expect(ack.ok).toBe(true);
    const bobMsg = await bobNewPromise;
    expect(bobMsg.text).toBe('Still delivered');
    await delay(20);
    expect(onMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects non-member, invalid payloads, invalid IDs, and cross-conversation clientId reuse', async () => {
    const harness = await createTestServer();
    const [alice, bob, carol] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
      createUser('carol@example.com', 'Carol'),
    ]);
    const conv = await createDirectConversation(alice._id, bob._id);
    const otherConv = await createDirectConversation(alice._id, carol._id);
    const convId = conv._id.toString();
    const otherConvId = otherConv._id.toString();

    const aliceSocket = harness.connectClient(alice._id.toString());
    const bobSocket = harness.connectClient(bob._id.toString());
    const carolSocket = harness.connectClient(carol._id.toString());
    await Promise.all([
      waitForConnect(aliceSocket),
      waitForConnect(bobSocket),
      waitForConnect(carolSocket),
    ]);
    await delay(100);

    const bobMessages: MessageDTO[] = [];
    bobSocket.on('message:new', (msg) => bobMessages.push(msg));

    // Non-member C cannot send into A-B conversation
    const nonMemberAck = await emitSendMessage(carolSocket, {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      text: 'Sneaky',
    });
    expect(nonMemberAck).toEqual({ ok: false, error: 'FORBIDDEN' });

    // Validation failure
    const invalidPayloadAck = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId: 'not-a-uuid',
      text: '   ',
    });
    expect(invalidPayloadAck).toEqual({ ok: false, error: 'VALIDATION_ERROR' });

    // Invalid ObjectId
    const invalidIdAck = await emitSendMessage(aliceSocket, {
      conversationId: 'not-an-object-id',
      clientId: crypto.randomUUID(),
      text: 'Hello',
    });
    expect(invalidIdAck).toEqual({ ok: false, error: 'INVALID_ID' });

    // Non-function ack does not crash server
    (aliceSocket as unknown as { emit: (ev: string, p: unknown, ack: unknown) => void }).emit(
      'message:send',
      { conversationId: convId, clientId: 'bad', text: '' },
      'not-a-function',
    );
    await delay(50);

    // Cross-conversation clientId reuse returns CONFLICT
    const sharedClientId = crypto.randomUUID();
    const firstConvAck = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId: sharedClientId,
      text: 'In conv 1',
    });
    expect(firstConvAck.ok).toBe(true);

    const conflictAck = await emitSendMessage(aliceSocket, {
      conversationId: otherConvId,
      clientId: sharedClientId,
      text: 'In conv 2',
    });
    expect(conflictAck).toEqual({ ok: false, error: 'CONFLICT' });

    await waitForNoEvent(
      () => bobMessages.some((m) => m.text === 'Sneaky' || m.text === 'In conv 2'),
      150,
      'unauthorized or conflicting message:new broadcast',
    );
    expect(await Message.countDocuments({ conversationId: conv._id })).toBe(1);
    expect(await Message.countDocuments({ conversationId: otherConv._id })).toBe(0);
  });

  it('tracks message:delivered per sender, syncs lastMessage.deliveredTo, and ignores invalid targets', async () => {
    const harness = await createTestServer();
    const [alice, bob, carol] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
      createUser('carol@example.com', 'Carol'),
    ]);
    const aliceId = alice._id.toString();
    const bobId = bob._id.toString();
    const carolId = carol._id.toString();

    const group = await Conversation.create({
      type: 'group',
      name: 'Receipts Group',
      members: [
        { userId: alice._id, role: 'admin', joinedAt: new Date() },
        { userId: bob._id, role: 'member', joinedAt: new Date() },
        { userId: carol._id, role: 'member', joinedAt: new Date() },
      ],
    });
    const groupId = group._id.toString();
    const otherConv = await createDirectConversation(alice._id, carol._id);

    const sysMsg = await harness.messageService.addSystemMessage(groupId, 'Group created');
    const { message: aliceMsg } = await harness.messageService.create({
      conversationId: groupId,
      senderId: aliceId,
      clientId: crypto.randomUUID(),
      text: 'From Alice',
      type: 'text',
    });
    const { message: bobMsg } = await harness.messageService.create({
      conversationId: groupId,
      senderId: bobId,
      clientId: crypto.randomUUID(),
      text: 'From Bob',
      type: 'text',
    });
    const { message: crossConvMsg } = await harness.messageService.create({
      conversationId: otherConv._id.toString(),
      senderId: aliceId,
      clientId: crypto.randomUUID(),
      text: 'Other conv',
      type: 'text',
    });

    const convBefore = await Conversation.findById(groupId).lean();
    const updatedAtBefore = convBefore!.updatedAt.getTime();

    const aliceSocket = harness.connectClient(aliceId);
    const bobSocket = harness.connectClient(bobId);
    const carolSocket = harness.connectClient(carolId);
    await Promise.all([
      waitForConnect(aliceSocket),
      waitForConnect(bobSocket),
      waitForConnect(carolSocket),
    ]);
    await delay(100);

    const aliceDelivered: DeliveredEvent[] = [];
    const bobDelivered: DeliveredEvent[] = [];
    const carolDelivered: DeliveredEvent[] = [];
    aliceSocket.on('message:delivered', (evt) => aliceDelivered.push(evt));
    bobSocket.on('message:delivered', (evt) => bobDelivered.push(evt));
    carolSocket.on('message:delivered', (evt) => carolDelivered.push(evt));

    // Carol acks Alice's msg, Bob's msg (duplicate id), system msg, and cross-conv msg
    await delay(20);
    const deliveredEvents = Promise.all([
      waitForEvent<DeliveredEvent>(aliceSocket, 'message:delivered'),
      waitForEvent<DeliveredEvent>(bobSocket, 'message:delivered'),
    ]);
    carolSocket.emit('message:delivered', {
      conversationId: groupId,
      messageIds: [aliceMsg.id, bobMsg.id, bobMsg.id, sysMsg.id, crossConvMsg.id],
    });

    await deliveredEvents;
    await delay(50);

    expect(aliceDelivered).toEqual([
      { conversationId: groupId, messageIds: [aliceMsg.id], userId: carolId },
    ]);
    expect(bobDelivered).toEqual([
      { conversationId: groupId, messageIds: [bobMsg.id], userId: carolId },
    ]);
    // Carol never gets echoed her own delivery receipt
    expect(carolDelivered).toEqual([]);

    // Verify DB state & lastMessage.deliveredTo sync without changing updatedAt
    const [dbAliceMsg, dbBobMsg, dbSysMsg, dbCrossMsg, convAfter] = await Promise.all([
      Message.findById(aliceMsg.id).lean(),
      Message.findById(bobMsg.id).lean(),
      Message.findById(sysMsg.id).lean(),
      Message.findById(crossConvMsg.id).lean(),
      Conversation.findById(groupId).lean(),
    ]);
    expect(dbAliceMsg?.deliveredTo.map(String)).toEqual([carolId]);
    expect(dbBobMsg?.deliveredTo.map(String)).toEqual([carolId]);
    expect(dbSysMsg?.deliveredTo).toEqual([]);
    expect(dbCrossMsg?.deliveredTo).toEqual([]);
    expect(convAfter?.lastMessage?.id.toString()).toBe(bobMsg.id);
    expect(convAfter?.lastMessage?.deliveredTo.map(String)).toEqual([carolId]);
    expect(convAfter?.updatedAt.getTime()).toBe(updatedAtBefore);

    // Repeating delivery ack emits nothing further
    carolSocket.emit('message:delivered', {
      conversationId: groupId,
      messageIds: [aliceMsg.id, bobMsg.id],
    });
    // Self-delivery by Alice emits nothing
    aliceSocket.emit('message:delivered', {
      conversationId: groupId,
      messageIds: [aliceMsg.id],
    });
    await waitForNoEvent(
      () => aliceDelivered.length > 1 || bobDelivered.length > 1,
      150,
      'duplicate or self message:delivered event',
    );
  });

  it('advances message:read monotonically and ignores stale or cross-conversation reads', async () => {
    const harness = await createTestServer();
    const [alice, bob, carol] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
      createUser('carol@example.com', 'Carol'),
    ]);
    const aliceId = alice._id.toString();
    const bobId = bob._id.toString();

    const conv = await createDirectConversation(alice._id, bob._id);
    const otherConv = await createDirectConversation(alice._id, carol._id);
    const convId = conv._id.toString();

    const { message: msg1 } = await harness.messageService.create({
      conversationId: convId,
      senderId: aliceId,
      clientId: crypto.randomUUID(),
      text: 'First',
      type: 'text',
    });
    const { message: msg2 } = await harness.messageService.create({
      conversationId: convId,
      senderId: aliceId,
      clientId: crypto.randomUUID(),
      text: 'Second',
      type: 'text',
    });
    const { message: otherMsg } = await harness.messageService.create({
      conversationId: otherConv._id.toString(),
      senderId: carol._id.toString(),
      clientId: crypto.randomUUID(),
      text: 'Other',
      type: 'text',
    });

    const convBefore = await Conversation.findById(convId).lean();
    const updatedAtBefore = convBefore!.updatedAt.getTime();

    const aliceSocket = harness.connectClient(aliceId);
    const bobSocket = harness.connectClient(bobId);
    const carolSocket = harness.connectClient(carol._id.toString());
    await Promise.all([
      waitForConnect(aliceSocket),
      waitForConnect(bobSocket),
      waitForConnect(carolSocket),
    ]);
    await delay(100);

    const aliceReads: ReadEvent[] = [];
    aliceSocket.on('message:read', (evt) => aliceReads.push(evt));

    // Bob marks message 2 read -> Alice receives message:read
    const firstReadPromise = waitForEvent<ReadEvent>(aliceSocket, 'message:read');
    bobSocket.emit('message:read', { conversationId: convId, messageId: msg2.id });
    expect(await firstReadPromise).toEqual({
      conversationId: convId,
      messageId: msg2.id,
      userId: bobId,
    });

    // Stale read for older message 1 -> ignored, no regression, no emit
    bobSocket.emit('message:read', { conversationId: convId, messageId: msg1.id });
    // Duplicate read for message 2 -> ignored, no emit
    bobSocket.emit('message:read', { conversationId: convId, messageId: msg2.id });
    // Cross-conversation messageId -> ignored, no emit
    bobSocket.emit('message:read', { conversationId: convId, messageId: otherMsg.id });
    // Non-member Carol -> ignored, no emit
    carolSocket.emit('message:read', { conversationId: convId, messageId: msg2.id });

    await waitForNoEvent(
      () => aliceReads.length > 1,
      150,
      'stale, duplicate, cross-conv, or unauthorized message:read event',
    );

    const convAfter = await Conversation.findById(convId).lean();
    const bobMember = convAfter?.members.find((m) => m.userId.toString() === bobId);
    expect(bobMember?.lastReadMessageId?.toString()).toBe(msg2.id);
    expect(convAfter?.updatedAt.getTime()).toBe(updatedAtBefore);
  });

  it('broadcasts typing without sender echo, ignores non-members, auto-expires, and clears on disconnect', async () => {
    const harness = await createTestServer({ typingTimeoutMs: 120 });
    const [alice, bob, carol] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
      createUser('carol@example.com', 'Carol'),
    ]);
    const aliceId = alice._id.toString();
    const bobId = bob._id.toString();
    const carolId = carol._id.toString();

    const conv = await createDirectConversation(alice._id, bob._id);
    const convId = conv._id.toString();

    const aliceSocket1 = harness.connectClient(aliceId);
    const aliceSocket2 = harness.connectClient(aliceId);
    const bobSocket = harness.connectClient(bobId);
    const carolSocket = harness.connectClient(carolId);
    await Promise.all([
      waitForConnect(aliceSocket1),
      waitForConnect(aliceSocket2),
      waitForConnect(bobSocket),
      waitForConnect(carolSocket),
    ]);
    await delay(100);

    const aliceTyping1: TypingEvent[] = [];
    const aliceTyping2: TypingEvent[] = [];
    const bobTyping: TypingEvent[] = [];
    aliceSocket1.on('typing', (evt) => aliceTyping1.push(evt));
    aliceSocket2.on('typing', (evt) => aliceTyping2.push(evt));
    bobSocket.on('typing', (evt) => bobTyping.push(evt));

    // A starts typing -> B receives, neither of A's sockets receives echo
    const typingStartPromise = waitForEvent<TypingEvent>(bobSocket, 'typing');
    aliceSocket1.emit('typing', { conversationId: convId, isTyping: true });
    expect(await typingStartPromise).toEqual({
      conversationId: convId,
      userId: aliceId,
      isTyping: true,
    });

    // Non-member Carol is ignored
    carolSocket.emit('typing', { conversationId: convId, isTyping: true });

    // Auto-expiry emits isTyping: false after typingTimeoutMs
    const autoExpirePromise = waitForEvent<TypingEvent>(bobSocket, 'typing');
    expect(await autoExpirePromise).toEqual({
      conversationId: convId,
      userId: aliceId,
      isTyping: false,
    });

    await waitForNoEvent(
      () =>
        aliceTyping1.length > 0 ||
        aliceTyping2.length > 0 ||
        bobTyping.some((evt) => evt.userId === carolId),
      80,
      'typing echo to sender or typing from non-member',
    );

    // Explicit isTyping: false clears timer and emits immediately
    const start2 = waitForEvent<TypingEvent>(bobSocket, 'typing');
    aliceSocket1.emit('typing', { conversationId: convId, isTyping: true });
    await start2;

    const stop2 = waitForEvent<TypingEvent>(bobSocket, 'typing');
    aliceSocket1.emit('typing', { conversationId: convId, isTyping: false });
    expect(await stop2).toEqual({
      conversationId: convId,
      userId: aliceId,
      isTyping: false,
    });
    const countAfterManualStop = bobTyping.length;
    await waitForNoEvent(
      () => bobTyping.length > countAfterManualStop,
      180,
      'duplicate auto-expiry after manual typing stop',
    );

    // Disconnect while typing emits isTyping: false
    const start3 = waitForEvent<TypingEvent>(bobSocket, 'typing');
    aliceSocket1.emit('typing', { conversationId: convId, isTyping: true });
    await start3;

    const stopOnDisconnect = waitForEvent<TypingEvent>(bobSocket, 'typing');
    const discPromise = waitForDisconnect(aliceSocket1);
    aliceSocket1.disconnect();
    await discPromise;

    expect(await stopOnDisconnect).toEqual({
      conversationId: convId,
      userId: aliceId,
      isTyping: false,
    });
    const countAfterDisconnect = bobTyping.length;
    await waitForNoEvent(
      () => bobTyping.length > countAfterDisconnect,
      180,
      'duplicate auto-expiry after disconnect',
    );
  });

  it('rate limits message:send to 20 per 10 seconds per user', async () => {
    const harness = await createTestServer();
    const [alice, bob] = await Promise.all([
      createUser('alice@example.com', 'Alice'),
      createUser('bob@example.com', 'Bob'),
    ]);
    const conv = await createDirectConversation(alice._id, bob._id);
    const convId = conv._id.toString();

    const aliceSocket = harness.connectClient(alice._id.toString());
    const bobSocket = harness.connectClient(bob._id.toString());
    await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);
    await delay(100);

    const bobMessages: MessageDTO[] = [];
    bobSocket.on('message:new', (msg) => bobMessages.push(msg));

    for (let i = 1; i <= 20; i += 1) {
      const ack = await emitSendMessage(aliceSocket, {
        conversationId: convId,
        clientId: crypto.randomUUID(),
        text: `Message ${i}`,
      });
      expect(ack.ok, `message ${i} should succeed`).toBe(true);
    }

    const limitedAck = await emitSendMessage(aliceSocket, {
      conversationId: convId,
      clientId: crypto.randomUUID(),
      text: 'Message 21',
    });
    expect(limitedAck).toEqual({ ok: false, error: 'RATE_LIMITED' });

    await waitForNoEvent(
      () => bobMessages.some((m) => m.text === 'Message 21'),
      150,
      'rate-limited message broadcast',
    );
    expect(await Message.countDocuments({ conversationId: conv._id })).toBe(20);
  });

  it('bounds latestSeqByConv across non-member bursts and suppresses out-of-order typing events', async () => {
    const timers = new Map<string, TypingTimerEntry>();
    const seqMapsByUser = new Map<string, Map<string, number>>();
    let assertCall = 0;
    let totalAssertCalls = 0;
    let markFirstEntered!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      markFirstEntered = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const harness = await createTestServer({
      conversationServiceOverride: (base) => ({
        ...base,
        assertMember: async (conversationId, userId) => {
          try {
            const doc = await base.assertMember(conversationId, userId);
            assertCall += 1;
            if (assertCall === 1) {
              markFirstEntered();
              await firstGate;
            }
            return doc;
          } finally {
            totalAssertCalls += 1;
          }
        },
      }),
      registerHandlers: (socket, ctx) => {
        const latestSeqByConv = new Map<string, number>();
        seqMapsByUser.set(ctx.userId, latestSeqByConv);
        registerTypingHandlers(socket, {
          ...ctx,
          typingTimeoutMs: 120,
          timers,
          latestSeqByConv,
        });
      },
    });

    try {
      const [alice, bob] = await Promise.all([
        createUser('alice@example.com', 'Alice'),
        createUser('bob@example.com', 'Bob'),
      ]);
      const aliceId = alice._id.toString();
      const bobId = bob._id.toString();
      const conv = await createDirectConversation(alice._id, bob._id);
      const convId = conv._id.toString();

      const aliceSocket = harness.connectClient(aliceId);
      const bobSocket = harness.connectClient(bobId);
      await Promise.all([waitForConnect(aliceSocket), waitForConnect(bobSocket)]);

      // Deterministically wait until both sockets finish joining conv:<convId>
      for (let i = 0; i < 100; i += 1) {
        const members = await harness.io.in(`conv:${convId}`).allSockets();
        if (members.size === 2) break;
        await delay(10);
      }
      expect((await harness.io.in(`conv:${convId}`).allSockets()).size).toBe(2);

      const bobTyping: TypingEvent[] = [];
      bobSocket.on('typing', (evt) => bobTyping.push(evt));

      // Rapid out-of-order typing: wait until first (true) is trapped, then emit second (false)
      const stopPromise = waitForEvent<TypingEvent>(bobSocket, 'typing');
      aliceSocket.emit('typing', { conversationId: convId, isTyping: true });
      await firstEntered;
      aliceSocket.emit('typing', { conversationId: convId, isTyping: false });
      expect(await stopPromise).toEqual({
        conversationId: convId,
        userId: aliceId,
        isTyping: false,
      });

      // Release slow isTyping=true; it must be suppressed and leave no leaked timer or seq entry
      releaseFirst();
      await waitForNoEvent(
        () => bobTyping.some((evt) => evt.isTyping),
        100,
        'stale out-of-order typing=true event',
      );

      const aliceSeqMap = seqMapsByUser.get(aliceId)!;
      expect(aliceSeqMap.size).toBe(0);
      expect(timers.size).toBe(0);

      // Burst of random valid 24-hex non-member conversation IDs plus malformed IDs
      const beforeBurst = totalAssertCalls;
      for (let i = 0; i < 25; i += 1) {
        aliceSocket.emit('typing', {
          conversationId: new mongoose.Types.ObjectId().toString(),
          isTyping: true,
        });
      }
      aliceSocket.emit('typing', { conversationId: 'not-a-valid-id', isTyping: true });
      for (let i = 0; i < 200 && totalAssertCalls < beforeBurst + 25; i += 1) {
        await delay(10);
      }
      expect(totalAssertCalls).toBe(beforeBurst + 25);
      await delay(50);

      expect(aliceSeqMap.size).toBe(0);
      expect(timers.size).toBe(0);
      expect(bobTyping).toEqual([{ conversationId: convId, userId: aliceId, isTyping: false }]);
    } finally {
      releaseFirst();
    }
  });
});
