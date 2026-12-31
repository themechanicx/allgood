import crypto from 'node:crypto';
import type { DemoJoinInput, PublicUser } from '@chat/shared';
import bcrypt from 'bcryptjs';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import mongoose from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { TokenService } from '../auth/tokens.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { MessageService } from '../messages/message.service.js';
import { User } from '../users/user.model.js';

export const DEMO_TTL_SEC = 24 * 60 * 60;
export const DEMO_TTL_MS = DEMO_TTL_SEC * 1000;
export const DEMO_LOGIN_KEY_PREFIX = 'demo:login:';
const DEMO_BCRYPT_COST = 10;

// Atomically reads and deletes a single-use demo join token on both Redis and ioredis-mock.
const GETDEL_SCRIPT = `
local v = redis.call('GET', KEYS[1])
if v then
  redis.call('DEL', KEYS[1])
end
return v
`;

export interface DemoServiceDeps {
  redis: Redis;
  tokens: TokenService;
  messageService: MessageService;
  webOrigin: string;
}

export interface StartDemoResult {
  user: PublicUser;
  accessToken: string;
  friendLoginUrl: string;
}

export interface JoinDemoResult {
  user: PublicUser;
  accessToken: string;
}

export interface DemoService {
  startDemo(res: Response): Promise<StartDemoResult>;
  joinDemo(res: Response, input: DemoJoinInput): Promise<JoinDemoResult>;
}

function buildDirectKey(a: string, b: string): string {
  const [first, second] = [a, b].sort();
  return `${first}:${second}`;
}

async function hashRandomPassword(): Promise<string> {
  return bcrypt.hash(crypto.randomBytes(24).toString('hex'), DEMO_BCRYPT_COST);
}

async function consumeLoginToken(redis: Redis, token: string): Promise<string | null> {
  const key = `${DEMO_LOGIN_KEY_PREFIX}${token}`;
  const value = await redis.eval(GETDEL_SCRIPT, 1, key);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function createDemoService({
  redis,
  tokens,
  messageService,
  webOrigin,
}: DemoServiceDeps): DemoService {
  const normalizedWebOrigin = webOrigin.replace(/\/$/, '');

  async function startDemo(res: Response): Promise<StartDemoResult> {
    const pairId = crypto.randomUUID();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DEMO_TTL_MS);

    const [youHash, friendHash, botHash] = await Promise.all([
      hashRandomPassword(),
      hashRandomPassword(),
      hashRandomPassword(),
    ]);

    const [you, friend, bot] = await Promise.all([
      User.create({
        email: `demo-${pairId}-1@demo.local`,
        passwordHash: youHash,
        name: 'You (demo)',
        isDemo: true,
        isBot: false,
        demoPairId: pairId,
        expiresAt,
      }),
      User.create({
        email: `demo-${pairId}-2@demo.local`,
        passwordHash: friendHash,
        name: 'Demo Friend',
        isDemo: true,
        isBot: false,
        demoPairId: pairId,
        expiresAt,
      }),
      User.create({
        email: `demo-${pairId}-bot@demo.local`,
        passwordHash: botHash,
        name: 'Echo Bot',
        isDemo: true,
        isBot: true,
        demoPairId: pairId,
        expiresAt,
      }),
    ]);

    const youId = you._id.toString();
    const friendId = friend._id.toString();
    const botId = bot._id.toString();

    const directConv = await Conversation.create({
      type: 'direct',
      directKey: buildDirectKey(youId, friendId),
      members: [
        { userId: you._id, role: 'member', joinedAt: now },
        { userId: friend._id, role: 'member', joinedAt: now },
      ],
    });
    const directConvId = directConv._id.toString();

    // Sequential creates guarantee deterministic message ordering and lastMessage.
    await messageService.create({
      conversationId: directConvId,
      senderId: friendId,
      clientId: crypto.randomUUID(),
      text: 'Hey! Welcome to allgood? 👋',
      type: 'text',
    });
    await messageService.create({
      conversationId: directConvId,
      senderId: youId,
      clientId: crypto.randomUUID(),
      text: "Clean interface. Let's test real-time chat!",
      type: 'text',
    });
    await messageService.create({
      conversationId: directConvId,
      senderId: friendId,
      clientId: crypto.randomUUID(),
      text: 'Open my tab from the top banner to chat & see read ticks live.',
      type: 'text',
    });

    const groupConv = await Conversation.create({
      type: 'group',
      name: 'Demo Team',
      members: [
        { userId: you._id, role: 'admin', joinedAt: now },
        { userId: friend._id, role: 'member', joinedAt: now },
        { userId: bot._id, role: 'member', joinedAt: now },
      ],
    });
    const groupConvId = groupConv._id.toString();

    await messageService.addSystemMessage(groupConvId, 'You (demo) created group "Demo Team"');
    await messageService.create({
      conversationId: groupConvId,
      senderId: botId,
      clientId: crypto.randomUUID(),
      text: "Hi! I'm Echo Bot. Send a message here and I'll reply in a moment.",
      type: 'text',
    });

    const joinToken = crypto.randomBytes(32).toString('base64url');
    await redis.set(`${DEMO_LOGIN_KEY_PREFIX}${joinToken}`, friendId, 'EX', DEMO_TTL_SEC);

    await tokens.issueRefresh(res, youId);
    const accessToken = tokens.signAccess(youId);
    const friendLoginUrl = `${normalizedWebOrigin}/demo/join?t=${encodeURIComponent(joinToken)}`;

    return {
      user: you.toPublic(),
      accessToken,
      friendLoginUrl,
    };
  }

  async function joinDemo(res: Response, input: DemoJoinInput): Promise<JoinDemoResult> {
    const friendId = await consumeLoginToken(redis, input.token);
    if (!friendId || !mongoose.isValidObjectId(friendId)) {
      throw new HttpError(410, 'DEMO_LINK_EXPIRED', 'Demo link was already used or has expired');
    }

    const friend = await User.findById(friendId);
    if (
      !friend ||
      !friend.isDemo ||
      friend.isBot ||
      (friend.expiresAt && friend.expiresAt.getTime() <= Date.now())
    ) {
      throw new HttpError(410, 'DEMO_LINK_EXPIRED', 'Demo link was already used or has expired');
    }

    const resolvedFriendId = friend._id.toString();
    if (input.setCookie !== false) {
      await tokens.issueRefresh(res, resolvedFriendId);
    }

    return {
      user: friend.toPublic(),
      accessToken: tokens.signAccess(resolvedFriendId),
    };
  }

  return {
    startDemo,
    joinDemo,
  };
}
