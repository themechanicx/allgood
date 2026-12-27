import crypto from 'node:crypto';
import type { ConversationDTO, PublicUser } from '@chat/shared';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { Message } from '../src/modules/messages/message.model.js';
import { User, type UserDocument } from '../src/modules/users/user.model.js';
import type { PresenceService, RealtimeEmitter } from '../src/realtime/types.js';
import { makeApp } from './setup.js';

interface TestUser {
  id: string;
  email: string;
  name: string;
  token: string;
  user: PublicUser;
}

function makeEmitterSpy() {
  const toUser = vi.fn();
  const toConversation = vi.fn();
  const joinConversation = vi.fn<RealtimeEmitter['joinConversation']>(async () => {});
  const leaveConversation = vi.fn<RealtimeEmitter['leaveConversation']>(async () => {});

  const emitter: RealtimeEmitter = {
    toUser: (userId, event, ...args) => toUser(userId, event, ...args),
    toConversation: (conversationId, event, ...args) =>
      toConversation(conversationId, event, ...args),
    joinConversation,
    leaveConversation,
  };

  return { emitter, toUser, toConversation, joinConversation, leaveConversation };
}

function makePresenceMock(onlineIds: string[] = []): PresenceService {
  const set = new Set(onlineIds);
  return {
    async connect() {
      return true;
    },
    async disconnect() {
      return true;
    },
    async isOnline(userIds: string[]) {
      return Object.fromEntries(userIds.map((id) => [id, set.has(id)]));
    },
  };
}

async function registerUser(
  app: ReturnType<typeof makeApp>['app'],
  email: string,
  name: string,
): Promise<TestUser> {
  const res = await request(app).post('/api/auth/register').send({
    email,
    password: 'strong-password-123',
    name,
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.user.id as string,
    email: res.body.user.email as string,
    name: res.body.user.name as string,
    token: res.body.accessToken as string,
    user: res.body.user as PublicUser,
  };
}

async function createSpecialUser(
  app: ReturnType<typeof makeApp>['app'],
  opts: {
    email: string;
    name: string;
    isDemo?: boolean;
    isBot?: boolean;
    demoPairId?: string;
  },
): Promise<{ doc: UserDocument; id: string; token: string }> {
  const password = 'strong-password-123';
  const passwordHash = await bcrypt.hash(password, 4);
  const doc = await User.create({
    email: opts.email,
    passwordHash,
    name: opts.name,
    isDemo: opts.isDemo ?? false,
    isBot: opts.isBot ?? false,
    ...(opts.demoPairId ? { demoPairId: opts.demoPairId } : {}),
  });

  let token = '';
  if (!opts.isBot) {
    const loginRes = await request(app).post('/api/auth/login').send({
      email: opts.email,
      password,
    });
    expect(loginRes.status).toBe(200);
    token = loginRes.body.accessToken as string;
  }

  return { doc, id: doc._id.toString(), token };
}

describe('conversations, groups, and user search routes', () => {
  it('requires authentication on all conversation and user search routes', async () => {
    const { app } = makeApp();
    const fakeId = new mongoose.Types.ObjectId().toString();

    const checks = [
      request(app).get('/api/users/search?q=alice'),
      request(app).post('/api/conversations/direct').send({ userId: fakeId }),
      request(app).post('/api/conversations/group').send({ name: 'Team', memberIds: [fakeId] }),
      request(app).get('/api/conversations'),
      request(app).patch(`/api/conversations/${fakeId}`).send({ name: 'New' }),
      request(app).post(`/api/conversations/${fakeId}/members`).send({ userIds: [fakeId] }),
      request(app).delete(`/api/conversations/${fakeId}/members/${fakeId}`),
      request(app).post(`/api/conversations/${fakeId}/admins/${fakeId}`),
    ];

    const responses = await Promise.all(checks);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('creates direct conversation idempotently (including reversed & concurrent calls) and populates presence', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app: setupApp } = makeApp();
    const alice = await registerUser(setupApp, 'alice@example.com', 'Alice');
    const bob = await registerUser(setupApp, 'bob@example.com', 'Bob');

    const { app } = makeApp({
      emitter: emitterSpy.emitter,
      presence: makePresenceMock([bob.id]),
    });

    const first = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });

    expect([200, 201]).toContain(first.status);
    const conv = first.body as ConversationDTO;
    expect(conv.type).toBe('direct');
    expect(conv.name).toBeNull();
    expect(conv.avatarUrl).toBeNull();
    expect(conv.members).toHaveLength(2);
    expect(conv.members.every((m) => typeof m.joinedAt === 'string' && !Number.isNaN(Date.parse(m.joinedAt)))).toBe(true);
    expect(conv.members.find((m) => m.user.id === bob.id)?.user.online).toBe(true);
    expect(conv.members.find((m) => m.user.id === alice.id)?.user.online).toBe(false);
    expect(conv.lastMessage).toBeNull();
    expect(conv.unreadCount).toBe(0);

    expect(emitterSpy.joinConversation).toHaveBeenCalledTimes(1);
    expect(emitterSpy.joinConversation).toHaveBeenCalledWith(
      expect.arrayContaining([alice.id, bob.id]),
      conv.id,
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(alice.id, 'conversation:new', expect.objectContaining({ id: conv.id }));
    expect(emitterSpy.toUser).toHaveBeenCalledWith(bob.id, 'conversation:new', expect.objectContaining({ id: conv.id }));

    // Repeat from Alice and reversed from Bob
    const repeat = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect([200, 201]).toContain(repeat.status);
    expect(repeat.body.id).toBe(conv.id);

    const reversed = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userId: alice.id });
    expect([200, 201]).toContain(reversed.status);
    expect(reversed.body.id).toBe(conv.id);

    // Concurrent race between a new pair
    const carol = await registerUser(app, 'carol@example.com', 'Carol');
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: carol.id }),
      request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${carol.token}`)
        .send({ userId: alice.id }),
    ]);
    expect([200, 201]).toContain(r1.status);
    expect([200, 201]).toContain(r2.status);
    expect(r1.body.id).toBe(r2.body.id);

    const directCount = await Conversation.countDocuments({ type: 'direct' });
    expect(directCount).toBe(2);

    // Self chat forbidden
    const selfChat = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: alice.id });
    expect(selfChat.status).toBe(400);
  });

  it('creates group with creator as admin, deduplicates members, posts system message, and emits events', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app } = makeApp({ emitter: emitterSpy.emitter });

    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');
    const carol = await registerUser(app, 'carol@example.com', 'Carol');

    const res = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Design Team', memberIds: [alice.id, bob.id, bob.id, carol.id] });

    expect(res.status).toBe(201);
    const group = res.body as ConversationDTO;
    expect(group.type).toBe('group');
    expect(group.name).toBe('Design Team');
    expect(group.avatarUrl).toBeNull();
    expect(group.members).toHaveLength(3);

    const aliceMember = group.members.find((m) => m.user.id === alice.id);
    const bobMember = group.members.find((m) => m.user.id === bob.id);
    const carolMember = group.members.find((m) => m.user.id === carol.id);
    expect(aliceMember?.role).toBe('admin');
    expect(bobMember?.role).toBe('member');
    expect(carolMember?.role).toBe('member');

    expect(group.lastMessage).not.toBeNull();
    expect(group.lastMessage?.type).toBe('system');
    expect(group.lastMessage?.senderId).toBeNull();
    expect(group.lastMessage?.text).toBe('Alice created group "Design Team"');

    const persisted = await Conversation.findById(group.id).lean();
    expect(persisted?.directKey).toBeUndefined();

    expect(emitterSpy.joinConversation).toHaveBeenCalledWith(
      expect.arrayContaining([alice.id, bob.id, carol.id]),
      group.id,
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      alice.id,
      'conversation:new',
      expect.objectContaining({ id: group.id }),
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      bob.id,
      'conversation:new',
      expect.objectContaining({ id: group.id }),
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      carol.id,
      'conversation:new',
      expect.objectContaining({ id: group.id }),
    );
  });

  it('enforces admin-only rename, addMembers, promote, and remove-other (403 for non-admin)', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app } = makeApp({ emitter: emitterSpy.emitter });

    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');
    const carol = await registerUser(app, 'carol@example.com', 'Carol');
    const dave = await registerUser(app, 'dave@example.com', 'Dave');

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Core', memberIds: [bob.id, carol.id] });
    const groupId = groupRes.body.id as string;
    emitterSpy.toUser.mockClear();
    emitterSpy.toConversation.mockClear();
    emitterSpy.joinConversation.mockClear();

    // Non-admin attempts
    const badRename = await request(app)
      .patch(`/api/conversations/${groupId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ name: 'Hacked' });
    expect(badRename.status).toBe(403);

    const badAdd = await request(app)
      .post(`/api/conversations/${groupId}/members`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userIds: [dave.id] });
    expect(badAdd.status).toBe(403);

    const badPromote = await request(app)
      .post(`/api/conversations/${groupId}/admins/${carol.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(badPromote.status).toBe(403);

    const badRemove = await request(app)
      .delete(`/api/conversations/${groupId}/members/${carol.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(badRemove.status).toBe(403);

    // Admin rename
    const renameRes = await request(app)
      .patch(`/api/conversations/${groupId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Platform Core' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.name).toBe('Platform Core');
    expect(renameRes.body.lastMessage?.text).toBe('Alice renamed the group to "Platform Core"');
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      alice.id,
      'conversation:updated',
      expect.objectContaining({ id: groupId, name: 'Platform Core' }),
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      bob.id,
      'conversation:updated',
      expect.objectContaining({ id: groupId, name: 'Platform Core' }),
    );
    expect(emitterSpy.toConversation).toHaveBeenCalledWith(
      groupId,
      'message:new',
      expect.objectContaining({ type: 'system', senderId: null }),
    );

    // Admin addMembers skips existing members
    emitterSpy.toUser.mockClear();
    emitterSpy.toConversation.mockClear();
    const addRes = await request(app)
      .post(`/api/conversations/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userIds: [bob.id, dave.id] });
    expect(addRes.status).toBe(200);
    expect(addRes.body.members).toHaveLength(4);
    expect(emitterSpy.joinConversation).toHaveBeenCalledWith([dave.id], groupId);
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      dave.id,
      'conversation:new',
      expect.objectContaining({ id: groupId }),
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      alice.id,
      'conversation:updated',
      expect.objectContaining({ id: groupId }),
    );
    expect(emitterSpy.toConversation).toHaveBeenCalledWith(
      groupId,
      'message:new',
      expect.objectContaining({ type: 'system', senderId: null }),
    );

    // Admin promote
    emitterSpy.toUser.mockClear();
    emitterSpy.toConversation.mockClear();
    const promoteRes = await request(app)
      .post(`/api/conversations/${groupId}/admins/${bob.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(promoteRes.status).toBe(200);
    expect(
      (promoteRes.body as ConversationDTO).members.find((m) => m.user.id === bob.id)?.role,
    ).toBe('admin');
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      alice.id,
      'conversation:updated',
      expect.objectContaining({ id: groupId }),
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      bob.id,
      'conversation:updated',
      expect.objectContaining({ id: groupId }),
    );
    expect(emitterSpy.toConversation).toHaveBeenCalledWith(
      groupId,
      'message:new',
      expect.objectContaining({ type: 'system', senderId: null }),
    );
  });

  it('evicts removed member from socket room, returns 404 on messages, promotes oldest remaining when last admin leaves, and deletes empty group', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app } = makeApp({ emitter: emitterSpy.emitter });

    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');
    const carol = await registerUser(app, 'carol@example.com', 'Carol');

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Ops', memberIds: [bob.id, carol.id] });
    const groupId = groupRes.body.id as string;

    // Make carol older than bob explicitly by joinedAt
    await Conversation.updateOne(
      { _id: groupId, 'members.userId': carol.id },
      { $set: { 'members.$.joinedAt': new Date('2025-01-01T00:00:00.000Z') } },
    );
    await Conversation.updateOne(
      { _id: groupId, 'members.userId': bob.id },
      { $set: { 'members.$.joinedAt': new Date('2025-02-01T00:00:00.000Z') } },
    );

    // Admin removes bob
    const removeBob = await request(app)
      .delete(`/api/conversations/${groupId}/members/${bob.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(removeBob.status).toBe(200);
    expect(emitterSpy.leaveConversation).toHaveBeenCalledWith(bob.id, groupId);
    expect(emitterSpy.toUser).toHaveBeenCalledWith(bob.id, 'conversation:removed', {
      conversationId: groupId,
    });

    const bobMsgs = await request(app)
      .get(`/api/conversations/${groupId}/messages`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobMsgs.status).toBe(404);

    // Re-add bob so two members remain (carol oldest, bob newest)
    const reAddBob = await request(app)
      .post(`/api/conversations/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userIds: [bob.id] });
    expect(reAddBob.status).toBe(200);

    // Last admin (alice) leaves -> carol (oldest joinedAt) promoted to admin
    emitterSpy.leaveConversation.mockClear();
    const aliceLeave = await request(app)
      .delete(`/api/conversations/${groupId}/members/${alice.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(aliceLeave.status).toBe(200);
    expect(emitterSpy.leaveConversation).toHaveBeenCalledWith(alice.id, groupId);

    const afterAliceLeft = aliceLeave.body as ConversationDTO;
    expect(afterAliceLeft.members.find((m) => m.user.id === carol.id)?.role).toBe('admin');
    expect(afterAliceLeft.members.find((m) => m.user.id === bob.id)?.role).toBe('member');

    // Verify system messages posted for leave + promotion
    const sysMessages = await Message.find({ conversationId: groupId, type: 'system' })
      .sort({ _id: 1 })
      .lean();
    expect(sysMessages.length).toBeGreaterThanOrEqual(4);
    expect(sysMessages[sysMessages.length - 1]?.text).toContain('Carol');
    expect(sysMessages[sysMessages.length - 1]?.text.toLowerCase()).toContain('admin');

    // Bob leaves
    const bobLeave = await request(app)
      .delete(`/api/conversations/${groupId}/members/${bob.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobLeave.status).toBe(200);

    // Last member (carol) leaves -> group and its messages deleted
    const carolLeave = await request(app)
      .delete(`/api/conversations/${groupId}/members/${carol.id}`)
      .set('Authorization', `Bearer ${carol.token}`);
    expect(carolLeave.status).toBe(204);

    expect(await Conversation.findById(groupId)).toBeNull();
    expect(await Message.countDocuments({ conversationId: groupId })).toBe(0);
  });

  it('orders GET /api/conversations by updatedAt desc and populates online status and unreadCount', async () => {
    const { app: setupApp } = makeApp();
    const alice = await registerUser(setupApp, 'alice@example.com', 'Alice');
    const bob = await registerUser(setupApp, 'bob@example.com', 'Bob');
    const carol = await registerUser(setupApp, 'carol@example.com', 'Carol');

    const { app } = makeApp({ presence: makePresenceMock([bob.id]) });

    const convBob = (
      await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: bob.id })
    ).body as ConversationDTO;

    const convCarol = (
      await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: carol.id })
    ).body as ConversationDTO;

    // Seed messages in convBob: 2 from bob (1 read, 1 unread), 1 from alice (excluded)
    const msg1 = await Message.create({
      conversationId: convBob.id,
      senderId: bob.id,
      type: 'text',
      text: 'first',
      clientId: crypto.randomUUID(),
    });
    const msg2 = await Message.create({
      conversationId: convBob.id,
      senderId: alice.id,
      type: 'text',
      text: 'my reply',
      clientId: crypto.randomUUID(),
    });
    const msg3 = await Message.create({
      conversationId: convBob.id,
      senderId: bob.id,
      type: 'text',
      text: 'unread from bob',
      clientId: crypto.randomUUID(),
    });
    await Conversation.updateOne(
      { _id: convBob.id, 'members.userId': alice.id },
      { $set: { 'members.$.lastReadMessageId': msg1._id, updatedAt: new Date('2026-06-01T00:00:00Z') } },
      { timestamps: false },
    );
    await Conversation.updateOne(
      { _id: convCarol.id },
      { $set: { updatedAt: new Date('2026-01-01T00:00:00Z') } },
      { timestamps: false },
    );
    expect(msg2._id).toBeDefined();
    expect(msg3._id).toBeDefined();

    const listRes = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(listRes.status).toBe(200);
    const list = listRes.body as ConversationDTO[];
    expect(list).toHaveLength(2);
    expect(list[0]?.id).toBe(convBob.id);
    expect(list[0]?.unreadCount).toBe(1);
    expect(list[0]?.members.find((m) => m.user.id === bob.id)?.user.online).toBe(true);
    expect(list[1]?.id).toBe(convCarol.id);
    expect(list[1]?.unreadCount).toBe(0);
    expect(list[1]?.members.find((m) => m.user.id === carol.id)?.user.online).toBe(false);
  });

  it('GET /api/users/search escapes regex chars, matches exact email or name prefix (case-insensitive), excludes self/demo/bot, caps at 20', async () => {
    const { app: setupApp } = makeApp();
    const me = await registerUser(setupApp, 'me@example.com', 'Me User');
    const alice = await registerUser(setupApp, 'alice.smith@example.com', 'Alice Smith');
    await registerUser(setupApp, 'bob.special@example.com', 'Bob (Dev)+[1]');
    await registerUser(setupApp, 'middle@example.com', 'NotAlice');
    await createSpecialUser(setupApp, {
      email: 'demo.alice@example.com',
      name: 'Alice Demo',
      isDemo: true,
      demoPairId: 'pair-1',
    });
    await createSpecialUser(setupApp, {
      email: 'bot.alice@example.com',
      name: 'Alice Bot',
      isDemo: true,
      isBot: true,
      demoPairId: 'pair-1',
    });

    const { app } = makeApp({ presence: makePresenceMock([alice.id]) });

    // Empty query returns []
    const empty = await request(app)
      .get('/api/users/search?q=   ')
      .set('Authorization', `Bearer ${me.token}`);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual([]);

    // Name prefix excludes self, NotAlice, demo, and bot
    const prefix = await request(app)
      .get('/api/users/search?q=ali')
      .set('Authorization', `Bearer ${me.token}`);
    expect(prefix.status).toBe(200);
    expect(prefix.body).toHaveLength(1);
    expect(prefix.body[0].id).toBe(alice.id);
    expect(prefix.body[0].online).toBe(true);

    // Excludes self
    const selfSearch = await request(app)
      .get('/api/users/search?q=me')
      .set('Authorization', `Bearer ${me.token}`);
    expect(selfSearch.status).toBe(200);
    expect(selfSearch.body).toEqual([]);

    // Exact email match (case-insensitive)
    const emailMatch = await request(app)
      .get('/api/users/search?q=ALICE.SMITH@EXAMPLE.COM')
      .set('Authorization', `Bearer ${me.token}`);
    expect(emailMatch.status).toBe(200);
    expect(emailMatch.body).toHaveLength(1);
    expect(emailMatch.body[0].id).toBe(alice.id);

    // Regex metacharacters escaped (".*" must NOT match everyone; literal "(Dev)+[1]" prefix matches)
    const wildcard = await request(app)
      .get('/api/users/search?q=.*')
      .set('Authorization', `Bearer ${me.token}`);
    expect(wildcard.status).toBe(200);
    expect(wildcard.body).toEqual([]);

    const literalSpecial = await request(app)
      .get(`/api/users/search?q=${encodeURIComponent('Bob (Dev)+[1]')}`)
      .set('Authorization', `Bearer ${me.token}`);
    expect(literalSpecial.status).toBe(200);
    expect(literalSpecial.body).toHaveLength(1);
    expect(literalSpecial.body[0].name).toBe('Bob (Dev)+[1]');

    // Max 20 results
    const bulkUsers = Array.from({ length: 25 }, (_, i) => ({
      email: `zuser${i}@example.com`,
      passwordHash: 'hash',
      name: `Zed ${i}`,
      isDemo: false,
      isBot: false,
    }));
    await User.insertMany(bulkUsers);
    const capped = await request(app)
      .get('/api/users/search?q=Zed')
      .set('Authorization', `Bearer ${me.token}`);
    expect(capped.status).toBe(200);
    expect(capped.body).toHaveLength(20);
  });

  it('blocks demo users from searching real users and skips presence lookup when empty', async () => {
    const presence = makePresenceMock();
    const isOnlineSpy = vi.spyOn(presence, 'isOnline');
    const { app } = makeApp({ presence });

    await registerUser(app, 'alice.real@example.com', 'Alice Real');
    const demoCaller = await createSpecialUser(app, {
      email: 'caller@demo.local',
      name: 'You (demo)',
      isDemo: true,
      demoPairId: 'pair-search-block',
    });

    const demoRes = await request(app)
      .get('/api/users/search?q=a')
      .set('Authorization', `Bearer ${demoCaller.token}`);
    expect(demoRes.status).toBe(200);
    expect(demoRes.body).toEqual([]);
    expect(isOnlineSpy).not.toHaveBeenCalled();

    // Real user with no matching users also skips presence lookup and handles >100 char queries safely
    const realCaller = await registerUser(app, 'searcher@example.com', 'Searcher');
    const longQuery = 'a'.repeat(150);
    const longRes = await request(app)
      .get(`/api/users/search?q=${longQuery}`)
      .set('Authorization', `Bearer ${realCaller.token}`);
    expect(longRes.status).toBe(200);
    expect(longRes.body).toEqual([]);
    expect(isOnlineSpy).not.toHaveBeenCalled();
  });

  it('demo user cannot open chat outside pair (403 on direct, group create, addMembers; real <-> demo 403; bot 403)', async () => {
    const { app } = makeApp();

    const real = await registerUser(app, 'real@example.com', 'Real');
    const demoA1 = await createSpecialUser(app, {
      email: 'a1@demo.local',
      name: 'Demo A1',
      isDemo: true,
      demoPairId: 'pair-a',
    });
    const demoA2 = await createSpecialUser(app, {
      email: 'a2@demo.local',
      name: 'Demo A2',
      isDemo: true,
      demoPairId: 'pair-a',
    });
    const demoB1 = await createSpecialUser(app, {
      email: 'b1@demo.local',
      name: 'Demo B1',
      isDemo: true,
      demoPairId: 'pair-b',
    });
    const bot = await createSpecialUser(app, {
      email: 'bot@demo.local',
      name: 'Bot',
      isDemo: true,
      isBot: true,
      demoPairId: 'pair-a',
    });

    // Allowed: demo A1 <-> demo A2 (same demoPairId)
    const okDirect = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${demoA1.token}`)
      .send({ userId: demoA2.id });
    expect([200, 201]).toContain(okDirect.status);

    // Allowed group inside pair-a
    const okGroup = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${demoA1.token}`)
      .send({ name: 'Demo Pair Group', memberIds: [demoA2.id] });
    expect(okGroup.status).toBe(201);
    const demoGroupId = okGroup.body.id as string;

    // Forbidden: direct across pairs, real <-> demo, demo <-> bot, real <-> bot
    for (const [token, targetId] of [
      [demoA1.token, demoB1.id],
      [demoA1.token, real.id],
      [real.token, demoA1.id],
      [demoA1.token, bot.id],
      [real.token, bot.id],
    ] as const) {
      const res = await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${token}`)
        .send({ userId: targetId });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    // Forbidden: group create outside pair / real <-> demo
    for (const [token, memberIds] of [
      [demoA1.token, [demoB1.id]],
      [demoA1.token, [demoA2.id, real.id]],
      [real.token, [demoA1.id]],
      [demoA1.token, [bot.id]],
    ] as const) {
      const res = await request(app)
        .post('/api/conversations/group')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Illegal Group', memberIds });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    // Forbidden: addMembers outside pair / real <-> demo / bot
    for (const targetId of [demoB1.id, real.id, bot.id]) {
      const res = await request(app)
        .post(`/api/conversations/${demoGroupId}/members`)
        .set('Authorization', `Bearer ${demoA1.token}`)
        .send({ userIds: [targetId] });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('returns 400 INVALID_ID for invalid ObjectIds (including 12-char strings) instead of 500', async () => {
    const { app } = makeApp();
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const validId = new mongoose.Types.ObjectId().toString();

    for (const badId of ['not-an-id', '123456789012']) {
      const direct = await request(app)
        .post('/api/conversations/direct')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userId: badId });
      expect(direct.status).toBe(400);
      expect(direct.body.error.code).toBe('INVALID_ID');

      const group = await request(app)
        .post('/api/conversations/group')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'Bad', memberIds: [badId] });
      expect(group.status).toBe(400);
      expect(group.body.error.code).toBe('INVALID_ID');

      const rename = await request(app)
        .patch(`/api/conversations/${badId}`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'Rename' });
      expect(rename.status).toBe(400);
      expect(rename.body.error.code).toBe('INVALID_ID');

      const add = await request(app)
        .post(`/api/conversations/${validId}/members`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ userIds: [badId] });
      expect(add.status).toBe(400);
      expect(add.body.error.code).toBe('INVALID_ID');

      const del = await request(app)
        .delete(`/api/conversations/${validId}/members/${badId}`)
        .set('Authorization', `Bearer ${alice.token}`);
      expect(del.status).toBe(400);
      expect(del.body.error.code).toBe('INVALID_ID');

      const promote = await request(app)
        .post(`/api/conversations/${validId}/admins/${badId}`)
        .set('Authorization', `Bearer ${alice.token}`);
      expect(promote.status).toBe(400);
      expect(promote.body.error.code).toBe('INVALID_ID');
    }
  });

  it('does not evict or emit conversation:removed when removeMember persistence fails', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app } = makeApp({ emitter: emitterSpy.emitter });
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Persist Test', memberIds: [bob.id] });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.id as string;

    emitterSpy.leaveConversation.mockClear();
    emitterSpy.toUser.mockClear();

    const saveSpy = vi
      .spyOn(Conversation.prototype, 'save')
      .mockRejectedValueOnce(new Error('DB write failed'));
    try {
      const failRemove = await request(app)
        .delete(`/api/conversations/${groupId}/members/${bob.id}`)
        .set('Authorization', `Bearer ${alice.token}`);
      expect(failRemove.status).toBe(500);
      expect(emitterSpy.leaveConversation).not.toHaveBeenCalled();
      expect(emitterSpy.toUser).not.toHaveBeenCalledWith(
        bob.id,
        'conversation:removed',
        expect.anything(),
      );
    } finally {
      saveSpy.mockRestore();
    }

    // Empty group delete failure must also not evict or emit conversation:removed
    const okRemoveBob = await request(app)
      .delete(`/api/conversations/${groupId}/members/${bob.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(okRemoveBob.status).toBe(200);

    emitterSpy.leaveConversation.mockClear();
    emitterSpy.toUser.mockClear();

    const deleteSpy = vi
      .spyOn(Conversation, 'deleteOne')
      .mockRejectedValueOnce(new Error('DB delete failed'));
    try {
      const failDelete = await request(app)
        .delete(`/api/conversations/${groupId}/members/${alice.id}`)
        .set('Authorization', `Bearer ${alice.token}`);
      expect(failDelete.status).toBe(500);
      expect(emitterSpy.leaveConversation).not.toHaveBeenCalled();
      expect(emitterSpy.toUser).not.toHaveBeenCalledWith(
        alice.id,
        'conversation:removed',
        expect.anything(),
      );
    } finally {
      deleteSpy.mockRestore();
    }
  });

  it('excludes system messages from unreadCount and emits per-recipient unreadCount on conversation:updated', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app } = makeApp({ emitter: emitterSpy.emitter });
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Unread Group', memberIds: [bob.id] });
    expect(groupRes.status).toBe(201);
    const group = groupRes.body as ConversationDTO;
    // System message from createGroup must NOT count as unread
    expect(group.unreadCount).toBe(0);

    // Add 2 text messages from Alice (Bob has NOT read them; Alice sent them)
    await Message.create([
      {
        conversationId: group.id,
        senderId: alice.id,
        type: 'text',
        text: 'msg 1',
        clientId: crypto.randomUUID(),
      },
      {
        conversationId: group.id,
        senderId: alice.id,
        type: 'text',
        text: 'msg 2',
        clientId: crypto.randomUUID(),
      },
    ]);

    emitterSpy.toUser.mockClear();
    emitterSpy.toConversation.mockClear();

    const renameRes = await request(app)
      .patch(`/api/conversations/${group.id}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Renamed Unread Group' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.unreadCount).toBe(0);

    // Per-recipient DTOs emitted with distinct unreadCount (system rename msg excluded!)
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      alice.id,
      'conversation:updated',
      expect.objectContaining({ id: group.id, name: 'Renamed Unread Group', unreadCount: 0 }),
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      bob.id,
      'conversation:updated',
      expect.objectContaining({ id: group.id, name: 'Renamed Unread Group', unreadCount: 2 }),
    );

    const bobListRes = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobListRes.status).toBe(200);
    expect((bobListRes.body as ConversationDTO[])[0]?.unreadCount).toBe(2);
  });

  it('normalizes uppercase 24-hex ObjectIds across direct, removeMember, and promoteAdmin', async () => {
    const emitterSpy = makeEmitterSpy();
    const { app } = makeApp({ emitter: emitterSpy.emitter });
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');
    const aliceUpper = alice.id.toUpperCase();
    const bobUpper = bob.id.toUpperCase();

    // Self-chat with uppercase hex must still be rejected with 400
    const selfUpper = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: aliceUpper });
    expect(selfUpper.status).toBe(400);

    // Direct chat created with uppercase hex emits to lowercase room & produces normalized directKey
    const firstDirect = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bobUpper });
    expect(firstDirect.status).toBe(201);
    expect(emitterSpy.joinConversation).toHaveBeenCalledWith(
      [alice.id, bob.id],
      firstDirect.body.id,
    );
    expect(emitterSpy.toUser).toHaveBeenCalledWith(
      bob.id,
      'conversation:new',
      expect.objectContaining({ id: firstDirect.body.id }),
    );

    const expectedDirectKey = [alice.id, bob.id].sort().join(':');
    const storedDirect = await Conversation.findById(firstDirect.body.id).lean();
    expect(storedDirect?.directKey).toBe(expectedDirectKey);

    // Repeat with lowercase hex returns the exact same conversation (no duplicate)
    const secondDirect = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect(secondDirect.status).toBe(200);
    expect(secondDirect.body.id).toBe(firstDirect.body.id);

    // promoteAdmin & removeMember match member cleanly with uppercase hex IDs
    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Hex Group', memberIds: [bobUpper] });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.id as string;

    const promoteUpper = await request(app)
      .post(`/api/conversations/${groupId.toUpperCase()}/admins/${bobUpper}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(promoteUpper.status).toBe(200);
    expect(
      (promoteUpper.body as ConversationDTO).members.find((m) => m.user.id === bob.id)?.role,
    ).toBe('admin');

    emitterSpy.leaveConversation.mockClear();
    emitterSpy.toUser.mockClear();
    const removeUpper = await request(app)
      .delete(`/api/conversations/${groupId.toUpperCase()}/members/${bobUpper}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(removeUpper.status).toBe(200);
    expect(emitterSpy.leaveConversation).toHaveBeenCalledWith(bob.id, groupId);
    expect(emitterSpy.toUser).toHaveBeenCalledWith(bob.id, 'conversation:removed', {
      conversationId: groupId,
    });
  });
});
