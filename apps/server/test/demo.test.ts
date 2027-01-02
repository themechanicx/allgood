import bcrypt from 'bcryptjs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ConversationDTO, MessageDTO } from '@chat/shared';
import { isScryptHash, verifyPassword } from '../src/lib/password.js';
import { RefreshToken } from '../src/modules/auth/refreshToken.model.js';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { createDemoBot } from '../src/modules/demo/bot.js';
import { runCleanup } from '../src/modules/demo/cleanup.js';
import { Message } from '../src/modules/messages/message.model.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { User } from '../src/modules/users/user.model.js';
import type { RealtimeEmitter } from '../src/realtime/types.js';
import { makeApp } from './setup.js';

function getSetCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function findRefreshSetCookie(res: request.Response): string | undefined {
  return getSetCookies(res).find((cookie) => cookie.startsWith('rt='));
}

function extractJoinToken(friendLoginUrl: string): string {
  const url = new URL(friendLoginUrl);
  const token = url.searchParams.get('t');
  if (!token) {
    throw new Error(`Missing join token in URL: ${friendLoginUrl}`);
  }
  return token;
}

function createRecordingEmitter() {
  const convEvents: Array<{ conversationId: string; event: string; payload: unknown }> = [];
  const emitter: RealtimeEmitter = {
    toUser() {},
    toConversation(conversationId, event, ...args) {
      convEvents.push({ conversationId, event, payload: args[0] });
    },
    async joinConversation() {},
    async leaveConversation() {},
  };
  return { emitter, convEvents };
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('try demo', () => {
  it('POST /api/demo creates demo pair + bot, sets rt cookie for You (demo), seeds direct (3 messages) and Demo Team group, and returns friendLoginUrl', async () => {
    const { app, redis } = makeApp({ webOrigin: 'https://relay.example.com/' });

    const before = Date.now();
    const res = await request(app).post('/api/demo');
    const after = Date.now();

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({
      id: expect.any(String),
      name: 'You (demo)',
      isDemo: true,
      isBot: false,
    });
    expect(res.body.user.email).toMatch(/^demo-[a-f0-9-]+-1@demo\.local$/);
    expect(res.body.user.passwordHash).toBeUndefined();

    const rtCookie = findRefreshSetCookie(res);
    expect(rtCookie).toBeDefined();
    expect(rtCookie).toMatch(/;\s*HttpOnly/i);
    expect(rtCookie).toMatch(/;\s*SameSite=Lax/i);
    expect(rtCookie).toMatch(/;\s*Path=\/api\/auth/i);

    const friendLoginUrl = res.body.friendLoginUrl as string;
    expect(friendLoginUrl).toMatch(/^https:\/\/relay\.example\.com\/demo\/join\?t=.+$/);
    const joinToken = extractJoinToken(friendLoginUrl);

    const redisVal = await redis.get(`demo:login:${joinToken}`);
    expect(redisVal).toEqual(expect.any(String));
    const ttl = await redis.ttl(`demo:login:${joinToken}`);
    expect(ttl).toBeGreaterThan(23 * 60 * 60);
    expect(ttl).toBeLessThanOrEqual(24 * 60 * 60);

    const youDoc = await User.findById(res.body.user.id).lean();
    expect(youDoc).not.toBeNull();
    const pairId = youDoc!.demoPairId;
    expect(pairId).toEqual(expect.any(String));

    const pairUsers = await User.find({ demoPairId: pairId }).lean();
    expect(pairUsers).toHaveLength(3);
    const expectedMinExpiry = before + 24 * 60 * 60 * 1000 - 1000;
    const expectedMaxExpiry = after + 24 * 60 * 60 * 1000 + 1000;
    for (const u of pairUsers) {
      expect(u.isDemo).toBe(true);
      expect(u.demoPairId).toBe(pairId);
      expect(u.expiresAt).toBeInstanceOf(Date);
      expect(u.expiresAt!.getTime()).toBeGreaterThanOrEqual(expectedMinExpiry);
      expect(u.expiresAt!.getTime()).toBeLessThanOrEqual(expectedMaxExpiry);
      expect(isScryptHash(u.passwordHash)).toBe(true);
      expect(await verifyPassword('', u.passwordHash)).toBe(false);
    }

    const friendDoc = pairUsers.find((u) => u.name === 'Demo Friend');
    const botDoc = pairUsers.find((u) => u.name === 'Echo Bot');
    expect(friendDoc).toBeDefined();
    expect(botDoc).toBeDefined();
    expect(botDoc!.isBot).toBe(true);
    expect(redisVal).toBe(friendDoc!._id.toString());

    const convRes = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(convRes.status).toBe(200);
    const convs = convRes.body as ConversationDTO[];
    expect(convs).toHaveLength(2);

    const directConv = convs.find((c) => c.type === 'direct');
    const groupConv = convs.find((c) => c.type === 'group');
    expect(directConv).toBeDefined();
    expect(groupConv).toBeDefined();

    const directMessagesRes = await request(app)
      .get(`/api/conversations/${directConv!.id}/messages`)
      .set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(directMessagesRes.status).toBe(200);
    const directMessages = directMessagesRes.body.messages as MessageDTO[];
    expect(directMessages).toHaveLength(3);
    expect(directMessages.every((m) => m.type === 'text')).toBe(true);
    expect(directMessages.map((m) => m.senderId)).toEqual([
      friendDoc!._id.toString(),
      youDoc!._id.toString(),
      friendDoc!._id.toString(),
    ]);

    expect(groupConv!.name).toBe('Demo Team');
    expect(groupConv!.members).toHaveLength(3);
    expect(groupConv!.members.find((m) => m.user.id === res.body.user.id)?.role).toBe('admin');
    expect(groupConv!.members.find((m) => m.user.id === friendDoc!._id.toString())?.role).toBe(
      'member',
    );
    expect(groupConv!.members.find((m) => m.user.id === botDoc!._id.toString())?.user.isBot).toBe(
      true,
    );
  });

  it('POST /api/demo/join works once, sets rt cookie when setCookie omitted or true, and returns 410 DEMO_LINK_EXPIRED on reuse or invalid token', async () => {
    const { app } = makeApp();

    const demo1 = await request(app).post('/api/demo');
    expect(demo1.status).toBe(201);
    const token1 = extractJoinToken(demo1.body.friendLoginUrl as string);

    const join1 = await request(app).post('/api/demo/join').send({ token: token1 });
    expect(join1.status).toBe(200);
    expect(join1.body.accessToken).toEqual(expect.any(String));
    expect(join1.body.user).toMatchObject({
      name: 'Demo Friend',
      isDemo: true,
      isBot: false,
    });
    expect(findRefreshSetCookie(join1)).toBeDefined();

    const reuse = await request(app).post('/api/demo/join').send({ token: token1 });
    expect(reuse.status).toBe(410);
    expect(reuse.body.error.code).toBe('DEMO_LINK_EXPIRED');

    const demo2 = await request(app).post('/api/demo');
    expect(demo2.status).toBe(201);
    const token2 = extractJoinToken(demo2.body.friendLoginUrl as string);

    const join2 = await request(app).post('/api/demo/join').send({ token: token2, setCookie: true });
    expect(join2.status).toBe(200);
    expect(findRefreshSetCookie(join2)).toBeDefined();

    const unknown = await request(app).post('/api/demo/join').send({ token: 'nonexistent-token' });
    expect(unknown.status).toBe(410);
    expect(unknown.body.error.code).toBe('DEMO_LINK_EXPIRED');

    const demo3 = await request(app).post('/api/demo');
    expect(demo3.status).toBe(201);
    const token3 = extractJoinToken(demo3.body.friendLoginUrl as string);
    const you3 = await User.findById(demo3.body.user.id).lean();
    await User.deleteOne({ demoPairId: you3!.demoPairId, name: 'Demo Friend' });
    const deletedFriend = await request(app).post('/api/demo/join').send({ token: token3 });
    expect(deletedFriend.status).toBe(410);
    expect(deletedFriend.body.error.code).toBe('DEMO_LINK_EXPIRED');
  });

  it('POST /api/demo/join with setCookie: false does not emit Set-Cookie or store a refresh token', async () => {
    const { app } = makeApp();

    const demo = await request(app).post('/api/demo');
    expect(demo.status).toBe(201);
    const token = extractJoinToken(demo.body.friendLoginUrl as string);

    const join = await request(app).post('/api/demo/join').send({ token, setCookie: false });
    expect(join.status).toBe(200);
    expect(join.body.accessToken).toEqual(expect.any(String));
    expect(join.body.user.name).toBe('Demo Friend');
    expect(join.headers['set-cookie']).toBeUndefined();

    const rtCount = await RefreshToken.countDocuments({ userId: join.body.user.id });
    expect(rtCount).toBe(0);
  });

  it('concurrent POST /api/demo/join calls redeem the token atomically: exactly one 200 and one 410', async () => {
    const { app } = makeApp();

    const demo = await request(app).post('/api/demo');
    expect(demo.status).toBe(201);
    const token = extractJoinToken(demo.body.friendLoginUrl as string);

    const [resA, resB] = await Promise.all([
      request(app).post('/api/demo/join').send({ token }),
      request(app).post('/api/demo/join').send({ token }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 410]);

    const failed = resA.status === 410 ? resA : resB;
    expect(failed.body.error.code).toBe('DEMO_LINK_EXPIRED');
  });

  it('runCleanup(+25h) deletes expired demo users, conversations, messages, and refresh tokens while leaving real users untouched', async () => {
    const { app } = makeApp();

    const realA = await request(app).post('/api/auth/register').send({
      email: 'real-a@example.com',
      password: 'password-1234',
      name: 'Real Alice',
    });
    const realB = await request(app).post('/api/auth/register').send({
      email: 'real-b@example.com',
      password: 'password-1234',
      name: 'Real Bob',
    });
    expect(realA.status).toBe(201);
    expect(realB.status).toBe(201);

    const realConvRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${realA.body.accessToken}`)
      .send({ userId: realB.body.user.id });
    expect(realConvRes.status).toBe(201);

    const messageService = createMessageService();
    await messageService.create({
      conversationId: realConvRes.body.id as string,
      senderId: realA.body.user.id as string,
      clientId: '11111111-1111-4111-8111-111111111111',
      text: 'Persistent real message',
      type: 'text',
    });

    const demo = await request(app).post('/api/demo');
    expect(demo.status).toBe(201);
    const joinToken = extractJoinToken(demo.body.friendLoginUrl as string);
    const friendJoin = await request(app).post('/api/demo/join').send({ token: joinToken });
    expect(friendJoin.status).toBe(200);

    const youDoc = await User.findById(demo.body.user.id).lean();
    const pairId = youDoc!.demoPairId!;
    const demoUserIds = (await User.find({ demoPairId: pairId }, { _id: 1 }).lean()).map(
      (u) => u._id,
    );
    expect(demoUserIds).toHaveLength(3);
    expect(await RefreshToken.countDocuments({ userId: { $in: demoUserIds } })).toBeGreaterThan(0);

    // Non-expired demo data must NOT be deleted.
    const earlySummary = await runCleanup(new Date(Date.now() + 1000));
    expect(earlySummary).toEqual({
      usersDeleted: 0,
      conversationsDeleted: 0,
      messagesDeleted: 0,
      filesDeleted: 0,
    });

    const summary = await runCleanup(new Date(Date.now() + 25 * 60 * 60 * 1000));
    expect(summary.usersDeleted).toBe(3);
    expect(summary.conversationsDeleted).toBe(2);
    expect(summary.messagesDeleted).toBe(5);

    expect(await User.countDocuments({ demoPairId: pairId })).toBe(0);
    expect(await Conversation.countDocuments({ 'members.userId': { $in: demoUserIds } })).toBe(0);
    expect(await RefreshToken.countDocuments({ userId: { $in: demoUserIds } })).toBe(0);

    expect(await User.countDocuments({ isDemo: false })).toBe(2);
    expect(await Conversation.findById(realConvRes.body.id)).not.toBeNull();
    expect(await Message.countDocuments({ conversationId: realConvRes.body.id })).toBe(1);
    expect(await RefreshToken.countDocuments({ userId: realA.body.user.id })).toBe(1);
    expect(await RefreshToken.countDocuments({ userId: realB.body.user.id })).toBe(1);
  });

  it('User expiresAt TTL index keeps a 24h backup buffer so hourly runCleanup runs before TTL deletion', async () => {
    await User.init();
    const indexes = await User.collection.indexes();
    const ttlIndex = indexes.find((idx) => idx.key?.expiresAt === 1);
    expect(ttlIndex).toBeDefined();
    expect(ttlIndex?.expireAfterSeconds).toBe(24 * 60 * 60);
    expect(ttlIndex?.expireAfterSeconds).toBeGreaterThanOrEqual(2 * 3600);
  });

  it('rate limits POST /api/demo to 5 per hour per IP (6th returns 429 RATE_LIMITED)', async () => {
    const { app } = makeApp();

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).post('/api/demo');
      expect(res.status).toBe(201);
    }

    const sixth = await request(app).post('/api/demo');
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('RATE_LIMITED');
  });

  it('bot replies in Demo Team with typing indicators, rotates replies, skips self/disabled/non-demo, and respects stop()', async () => {
    const { app } = makeApp();
    const demo = await request(app).post('/api/demo');
    expect(demo.status).toBe(201);

    const convRes = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${demo.body.accessToken}`);
    const convs = convRes.body as ConversationDTO[];
    const groupConv = convs.find((c) => c.type === 'group')!;
    const directConv = convs.find((c) => c.type === 'direct')!;
    const botMember = groupConv.members.find((m) => m.user.isBot)!;
    const youId = demo.body.user.id as string;

    const messageService = createMessageService();
    const { emitter, convEvents } = createRecordingEmitter();
    const bot = createDemoBot({
      emitter,
      messageService,
      enabled: true,
      delayMs: 25,
      typingMs: 10,
    });

    try {
      const firstSent = await messageService.create({
        conversationId: groupConv.id,
        senderId: youId,
        clientId: '22222222-2222-4222-8222-222222222222',
        text: 'Hello bot!',
        type: 'text',
      });
      await bot.onMessage(groupConv.id, firstSent.message);

      await waitFor(() => convEvents.some((e) => e.event === 'message:new'));

      expect(convEvents.map((e) => e.event)).toEqual(['typing', 'typing', 'message:new']);
      expect(convEvents[0]).toEqual({
        conversationId: groupConv.id,
        event: 'typing',
        payload: { conversationId: groupConv.id, userId: botMember.user.id, isTyping: true },
      });
      expect(convEvents[1]).toEqual({
        conversationId: groupConv.id,
        event: 'typing',
        payload: { conversationId: groupConv.id, userId: botMember.user.id, isTyping: false },
      });
      const reply1 = convEvents[2]!.payload as MessageDTO;
      expect(reply1.senderId).toBe(botMember.user.id);
      expect(reply1.text.length).toBeGreaterThan(0);

      // Bot must NOT reply to its own message.
      convEvents.length = 0;
      await bot.onMessage(groupConv.id, reply1);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(convEvents).toHaveLength(0);

      // Second message gets a different (rotating) reply.
      const secondSent = await messageService.create({
        conversationId: groupConv.id,
        senderId: youId,
        clientId: '33333333-3333-4333-8333-333333333333',
        text: 'Ping again!',
        type: 'text',
      });
      await bot.onMessage(groupConv.id, secondSent.message);
      await waitFor(() => convEvents.some((e) => e.event === 'message:new'));
      const reply2 = convEvents.find((e) => e.event === 'message:new')!.payload as MessageDTO;
      expect(reply2.text).not.toBe(reply1.text);

      // Bot must NOT reply in a conversation without the bot.
      convEvents.length = 0;
      const directSent = await messageService.create({
        conversationId: directConv.id,
        senderId: youId,
        clientId: '44444444-4444-4444-8444-444444444444',
        text: 'Just between us',
        type: 'text',
      });
      await bot.onMessage(directConv.id, directSent.message);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(convEvents).toHaveLength(0);

      // Bot must NOT reply to a non-demo user even if added to the conversation.
      const realUser = await User.create({
        email: 'outsider@example.com',
        passwordHash: await bcrypt.hash('password-1234', 10),
        name: 'Outsider',
        isDemo: false,
        isBot: false,
      });
      await Conversation.updateOne(
        { _id: groupConv.id },
        { $push: { members: { userId: realUser._id, role: 'member', joinedAt: new Date() } } },
      );
      convEvents.length = 0;
      const realSent = await messageService.create({
        conversationId: groupConv.id,
        senderId: realUser._id.toString(),
        clientId: '55555555-5555-4555-8555-555555555555',
        text: 'Non-demo ping',
        type: 'text',
      });
      await bot.onMessage(groupConv.id, realSent.message);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(convEvents).toHaveLength(0);

      // Disabled bot must NOT emit typing or reply.
      const disabledBot = createDemoBot({
        emitter,
        messageService,
        enabled: false,
        delayMs: 10,
      });
      convEvents.length = 0;
      await disabledBot.onMessage(groupConv.id, firstSent.message);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(convEvents).toHaveLength(0);
      disabledBot.stop();

      // stop() cancels a pending scheduled reply.
      const slowBot = createDemoBot({
        emitter,
        messageService,
        enabled: true,
        delayMs: 150,
      });
      convEvents.length = 0;
      await slowBot.onMessage(groupConv.id, firstSent.message);
      slowBot.stop();
      await new Promise((resolve) => setTimeout(resolve, 220));
      expect(convEvents.some((e) => e.event === 'message:new')).toBe(false);
    } finally {
      bot.stop();
    }
  });
});
