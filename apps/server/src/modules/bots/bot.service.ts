import crypto from 'node:crypto';
import type { CreateBotInput, InlineButtonDTO, UpdateBotInput } from '@chat/shared';
import { hashPassword } from '../../lib/password.js';
import { HttpError } from '../../lib/errors.js';
import { assertSafePublicUrl, pinnedRequest } from '../../lib/ssrf.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { isDuplicateKeyError, parseObjectId, type MessageService } from '../messages/message.service.js';
import { recordAuditLog } from '../safety/auditLog.model.js';
import { User } from '../users/user.model.js';
import { Bot, type BotDocument } from './bot.model.js';
import { BotUpdate } from './botUpdate.model.js';

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function isSafeWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !h ||
      h === 'localhost' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h === '::1' ||
      h === '::' ||
      h.startsWith('::ffff:') ||
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      /^fe[89ab]/.test(h) ||
      h.startsWith('ff') ||
      h === '0.0.0.0' ||
      h.startsWith('0.') ||
      h.startsWith('127.') ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      h.startsWith('169.254.') ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function createBotService({
  conversationService,
  messageService,
  emitter,
}: {
  conversationService: ConversationService;
  messageService: MessageService;
  emitter: RealtimeEmitter;
}) {
  async function generateBotCredentials() {
    const rawToken = `rly_bot_${crypto.randomBytes(24).toString('base64url')}`;
    return { rawToken, tokenHash: hashToken(rawToken) };
  }

  async function listMine(ownerId: string) {
    const docs = await Bot.find({ ownerId: parseObjectId(ownerId, 'user ID') })
      .sort({ createdAt: -1 })
      .exec();
    return docs.map((d) => d.toDTO());
  }

  async function listMarketplace() {
    const docs = await Bot.find({ isPublic: true, isSuspended: false })
      .sort({ messagesSent: -1, createdAt: -1 })
      .limit(50)
      .exec();
    return docs.map((d) => d.toDTO());
  }

  async function create(ownerId: string, input: CreateBotInput) {
    const ownerOid = parseObjectId(ownerId, 'user ID');
    if (input.webhookUrl) {
      await assertSafePublicUrl(input.webhookUrl, {
        requireHttps: true,
        skipDnsLookup: process.env.NODE_ENV === 'test',
      });
    }
    const { rawToken, tokenHash } = await generateBotCredentials();
    const webhookSecret = crypto.randomBytes(20).toString('hex');
    const pwHash = await hashPassword(crypto.randomBytes(24).toString('hex'));
    const botUser = await User.create({
      email: `bot+${input.username}.${crypto.randomBytes(3).toString('hex')}@bots.relay.local`,
      passwordHash: pwHash,
      name: input.name,
      username: `bot_${input.username}`.slice(0, 24),
      isBot: true,
      isDemo: false,
      isGuest: false,
    });

    try {
      const bot = await Bot.create({
        botUserId: botUser._id,
        ownerId: ownerOid,
        name: input.name,
        username: input.username,
        description: input.description,
        tokenHash,
        webhookSecret,
        webhookUrl: input.webhookUrl || null,
        commands: input.commands,
        permissions: input.permissions,
        isPublic: input.isPublic,
      });
      await recordAuditLog(ownerOid, 'bot_token_created', { botId: bot._id.toString() });
      return { bot: bot.toDTO(), token: rawToken };
    } catch (err) {
      await User.deleteOne({ _id: botUser._id }).catch(() => undefined);
      if (isDuplicateKeyError(err)) {
        throw new HttpError(409, 'USERNAME_TAKEN', 'Bot username is already taken');
      }
      throw err;
    }
  }

  async function assertOwner(botId: string, ownerId: string): Promise<BotDocument> {
    const bot = await Bot.findById(parseObjectId(botId, 'bot ID')).exec();
    if (!bot) throw new HttpError(404, 'NOT_FOUND', 'Bot not found');
    if (bot.ownerId.toString() !== ownerId) {
      throw new HttpError(403, 'FORBIDDEN', 'Only the bot owner can manage this bot');
    }
    return bot;
  }

  async function update(ownerId: string, botId: string, input: UpdateBotInput) {
    const bot = await assertOwner(botId, ownerId);
    if (input.webhookUrl) {
      await assertSafePublicUrl(input.webhookUrl, {
        requireHttps: true,
        skipDnsLookup: process.env.NODE_ENV === 'test',
      });
    }
    if (input.name !== undefined) {
      bot.name = input.name;
      await User.updateOne({ _id: bot.botUserId }, { $set: { name: input.name } }).exec();
    }
    if (input.description !== undefined) bot.description = input.description;
    if (input.webhookUrl !== undefined) bot.webhookUrl = input.webhookUrl || null;
    if (input.commands !== undefined) bot.commands = input.commands;
    if (input.isPublic !== undefined) bot.isPublic = input.isPublic;
    if (input.isSuspended !== undefined) bot.isSuspended = input.isSuspended;
    await bot.save();
    return bot.toDTO();
  }

  async function rotateToken(ownerId: string, botId: string) {
    const bot = await assertOwner(botId, ownerId);
    const { rawToken, tokenHash } = await generateBotCredentials();
    bot.tokenHash = tokenHash;
    await bot.save();
    await recordAuditLog(ownerId, 'bot_token_rotated', { botId: bot._id.toString() });
    return { bot: bot.toDTO(), token: rawToken };
  }

  async function remove(ownerId: string, botId: string) {
    const bot = await assertOwner(botId, ownerId);
    await Promise.all([
      BotUpdate.deleteMany({ botId: bot._id }).exec(),
      Bot.deleteOne({ _id: bot._id }).exec(),
    ]);
  }

  async function startChat(actorId: string, botId: string) {
    const actorOid = parseObjectId(actorId, 'user ID');
    const bot = await Bot.findById(parseObjectId(botId, 'bot ID')).exec();
    if (!bot || bot.isSuspended) throw new HttpError(404, 'NOT_FOUND', 'Bot unavailable');
    if (!bot.isPublic && bot.ownerId.toString() !== actorId) {
      throw new HttpError(403, 'FORBIDDEN', 'This bot is private');
    }
    const botUserId = bot.botUserId.toString();
    const [first, second] = [actorId, botUserId].sort();
    const directKey = `${first}:${second}`;
    let conv = await Conversation.findOne({ directKey }).exec();
    if (!conv) {
      conv = await Conversation.create({
        type: 'direct',
        directKey,
        members: [
          { userId: actorOid, role: 'member', joinedAt: new Date() },
          { userId: bot.botUserId, role: 'member', joinedAt: new Date() },
        ],
      });
      await emitter.joinConversation([actorId, botUserId], conv._id.toString());
      const dto = await conversationService.toDTO(conv, actorId);
      emitter.toUser(actorId, 'conversation:new', dto);
      return dto;
    }
    return conversationService.toDTO(conv, actorId);
  }

  async function authenticateBotToken(rawToken: string): Promise<BotDocument> {
    if (!rawToken || !rawToken.startsWith('rly_bot_')) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Invalid bot token');
    }
    const bot = await Bot.findOne({ tokenHash: hashToken(rawToken) }).exec();
    if (!bot) throw new HttpError(401, 'UNAUTHORIZED', 'Invalid bot token');
    if (bot.isSuspended) throw new HttpError(403, 'BOT_SUSPENDED', 'Bot is suspended');
    return bot;
  }

  async function enqueueUpdate(
    bot: BotDocument,
    kind: 'message' | 'callback_query',
    payload: Record<string, unknown>,
  ): Promise<void> {
    const last = await BotUpdate.findOne({ botId: bot._id }).sort({ updateSeq: -1 }).lean();
    const nextSeq = (last?.updateSeq ?? 0) + 1;
    await BotUpdate.create({ botId: bot._id, updateSeq: nextSeq, kind, payload });
    if (bot.webhookUrl && isSafeWebhookUrl(bot.webhookUrl)) {
      const webhookUrl = bot.webhookUrl;
      const body = JSON.stringify({ updateId: nextSeq, kind, payload });
      const sig = crypto.createHmac('sha256', bot.webhookSecret).update(body).digest('hex');
      void assertSafePublicUrl(webhookUrl, {
        requireHttps: true,
        skipDnsLookup: process.env.NODE_ENV === 'test',
      })
        .then((safe) =>
          pinnedRequest(safe.url, safe.pinnedIp, safe.family, {
            method: 'POST',
            timeoutMs: 5000,
            maxBytes: 16 * 1024,
            body,
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': String(Buffer.byteLength(body)),
              'X-Relay-Signature-256': `sha256=${sig}`,
            },
          }),
        )
        .catch(() => undefined);
    }
  }

  async function sendBotMessage(
    bot: BotDocument,
    input: { conversationId: string; text: string; inlineButtons?: InlineButtonDTO[][] },
  ) {
    const convOid = parseObjectId(input.conversationId, 'conversation ID');
    const conv = await Conversation.findOne({
      _id: convOid,
      'members.userId': bot.botUserId,
    }).lean();
    if (!conv) {
      throw new HttpError(403, 'FORBIDDEN', 'Bot is not a member of this conversation');
    }
    const { message } = await messageService.create({
      conversationId: input.conversationId,
      senderId: bot.botUserId.toString(),
      clientId: crypto.randomUUID(),
      type: 'text',
      text: input.text,
      inlineButtons: input.inlineButtons,
      botId: bot._id.toString(),
    });
    await Bot.updateOne({ _id: bot._id }, { $inc: { messagesSent: 1 } }).exec();
    emitter.toConversation(input.conversationId, 'message:new', message);
    return message;
  }

  async function getUpdates(bot: BotDocument, offset = 0, limit = 20) {
    const clamped = Math.min(Math.max(limit, 1), 50);
    const docs = await BotUpdate.find({ botId: bot._id, updateSeq: { $gt: offset } })
      .sort({ updateSeq: 1 })
      .limit(clamped)
      .lean();
    return docs.map((d) => ({
      updateId: d.updateSeq,
      kind: d.kind,
      payload: d.payload,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  async function handleCallback(
    actorId: string,
    conversationId: string,
    messageId: string,
    callbackData: string,
  ) {
    await conversationService.assertMember(conversationId, actorId);
    const msg = await messageService.listMessages(conversationId, { viewerUserId: actorId });
    const target = msg.messages.find((m) => m.id === messageId);
    if (!target || !target.botId) {
      throw new HttpError(404, 'NOT_FOUND', 'Bot message not found');
    }
    const bot = await Bot.findById(target.botId).exec();
    if (!bot || bot.isSuspended) throw new HttpError(404, 'NOT_FOUND', 'Bot unavailable');
    await enqueueUpdate(bot, 'callback_query', {
      conversationId,
      messageId,
      fromUserId: actorId,
      data: callbackData,
    });
    return { ok: true };
  }

  return {
    listMine,
    listMarketplace,
    create,
    update,
    rotateToken,
    remove,
    startChat,
    authenticateBotToken,
    enqueueUpdate,
    sendBotMessage,
    getUpdates,
    handleCallback,
  };
}

export type BotService = ReturnType<typeof createBotService>;
