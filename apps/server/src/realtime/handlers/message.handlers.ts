import crypto from 'node:crypto';
import {
  deleteMessageSchema,
  editMessageSchema,
  messageDeliveredSchema,
  pollVoteSchema,
  reactMessageSchema,
  readSchema,
  revealMessageSchema,
  sendMessageSchema,
  type MessageDTO,
  type SendMessageAckResult,
  type SimpleMessageAckResult,
} from '@chat/shared';
import type { Redis } from 'ioredis';
import type { Types } from 'mongoose';
import type { Logger } from 'pino';
import { HttpError } from '../../lib/errors.js';
import { consumeRateLimit } from '../../lib/rateLimit.js';
import { Bot } from '../../modules/bots/bot.model.js';
import { BotUpdate } from '../../modules/bots/botUpdate.model.js';
import { BusinessProfile } from '../../modules/business/business.model.js';
import { Conversation } from '../../modules/conversations/conversation.model.js';
import { Message } from '../../modules/messages/message.model.js';
import { parseObjectId, redactUnrevealedWhisper, type MessageService } from '../../modules/messages/message.service.js';
import { areUsersBlocked } from '../../modules/safety/blocks.js';
import { User } from '../../modules/users/user.model.js';
import type { SocketHandlerContext } from '../io.js';
import type { AppSocket } from '../types.js';

export const MESSAGE_RATE_LIMIT_POINTS = 20;
export const MESSAGE_RATE_LIMIT_DURATION_SEC = 10;

export type OnMessageHook = (conversationId: string, message: MessageDTO) => void | Promise<void>;

export interface MessageHandlerContext extends SocketHandlerContext {
  redis: Redis;
  messageService: MessageService;
  logger?: Logger;
  onMessage?: OnMessageHook;
}

function tryParseObjectId(value: string): Types.ObjectId | null {
  try {
    return parseObjectId(value);
  } catch {
    return null;
  }
}

function mapMembershipError(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.code === 'INVALID_ID') return 'INVALID_ID';
    if (err.status === 404 || err.status === 403) return 'FORBIDDEN';
    return err.code;
  }
  return 'INTERNAL_ERROR';
}

export function registerMessageHandlers(socket: AppSocket, ctx: MessageHandlerContext): void {
  const { userId, redis, emitter, conversationService, messageService, logger, onMessage } = ctx;

  socket.on('message:send', (payload, ack) => {
    const safeAck: (res: SendMessageAckResult) => void =
      typeof ack === 'function' ? ack : () => {};

    void (async () => {
      try {
        const parsed = sendMessageSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }

        const rate = await consumeRateLimit(
          redis,
          `rl:msg:${userId}`,
          MESSAGE_RATE_LIMIT_POINTS,
          MESSAGE_RATE_LIMIT_DURATION_SEC,
        );
        if (!rate.allowed) {
          safeAck({ ok: false, error: 'RATE_LIMITED' });
          return;
        }

        const convOid = tryParseObjectId(parsed.data.conversationId);
        if (!convOid) {
          safeAck({ ok: false, error: 'INVALID_ID' });
          return;
        }
        const convId = convOid.toString();

        try {
          const convDoc = await conversationService.assertMember(convId, userId);
          if (convDoc.type === 'direct') {
            const other = convDoc.members.find((m) => m.userId.toString() !== userId);
            if (other && (await areUsersBlocked(userId, other.userId.toString()))) {
              safeAck({ ok: false, error: 'BLOCKED' });
              return;
            }
          } else if (convDoc.onlyAdminsCanPost) {
            const member = convDoc.members.find((m) => m.userId.toString() === userId);
            if (!member || member.role !== 'admin') {
              safeAck({ ok: false, error: 'ADMINS_ONLY' });
              return;
            }
          }
        } catch (err) {
          safeAck({ ok: false, error: mapMembershipError(err) });
          return;
        }

        let created: boolean;
        let message: MessageDTO;
        try {
          const result = await messageService.create({
            conversationId: convId,
            senderId: userId,
            clientId: parsed.data.clientId,
            text: parsed.data.text,
            type: parsed.data.type,
            attachment: parsed.data.attachment,
            poll: parsed.data.poll,
            checklist: parsed.data.checklist,
            viewOnce: parsed.data.viewOnce,
            vault: parsed.data.vault,
            event: parsed.data.event,
            location: parsed.data.location,
            contactCard: parsed.data.contactCard,
            sticker: parsed.data.sticker,
            encryptedPayload: parsed.data.encryptedPayload,
            replyToId: parsed.data.replyToId,
            ephemeralTtlSec: parsed.data.ephemeralTtlSec,
            silent: parsed.data.silent,
          });
          created = result.created;
          message = result.message;
        } catch (err) {
          if (err instanceof HttpError) {
            safeAck({ ok: false, error: err.code });
            return;
          }
          throw err;
        }

        safeAck({ ok: true, message });

        if (created) {
          void Conversation.updateOne(
            { _id: convOid, 'members.userId': userId },
            { $set: { 'members.$.markedUnread': false } },
            { timestamps: false },
          ).catch(() => undefined);
          if (message.ephemeral && !message.ephemeral.expiresAt) {
            const redacted = redactUnrevealedWhisper(message);
            const conv = await Conversation.findById(convId, { 'members.userId': 1 }).lean();
            for (const m of conv?.members ?? []) {
              const mid = m.userId.toString();
              emitter.toUser(mid, 'message:new', mid === userId ? message : redacted);
            }
          } else if (message.viewOnce) {
            const conv = await Conversation.findById(convId, { 'members.userId': 1 }).lean();
            for (const m of conv?.members ?? []) {
              const mid = m.userId.toString();
              emitter.toUser(mid, 'message:new', {
                ...message,
                attachment: message.attachment ? { ...message.attachment, url: '' } : null,
                viewOnceState: mid === userId ? 'sent' : 'unopened',
              });
            }
          } else if (message.vault) {
            emitter.toConversation(convId, 'message:new', {
              ...message,
              attachment: message.attachment ? { ...message.attachment, url: '' } : null,
            });
          } else {
            emitter.toConversation(convId, 'message:new', message);
          }
          // Non-blocking bot update & business greeting/away auto-reply hooks
          void (async () => {
            const convFull = await Conversation.findById(convId, {
              type: 1,
              members: 1,
              isSecretChat: 1,
            }).lean();
            if (!convFull || convFull.isSecretChat || message.ephemeral) return;
            const otherIds = convFull.members
              .map((m) => m.userId.toString())
              .filter((id) => id !== userId);
            if (otherIds.length === 0) return;

            const bots = await Bot.find({
              botUserId: { $in: otherIds },
              isSuspended: false,
            }).lean();
            for (const bot of bots) {
              if (convFull.type === 'group' && !message.text.startsWith('/')) continue;
              const last = await BotUpdate.findOne({ botId: bot._id }).sort({ updateSeq: -1 }).lean();
              await BotUpdate.create({
                botId: bot._id,
                updateSeq: (last?.updateSeq ?? 0) + 1,
                kind: 'message',
                payload: {
                  conversationId: convId,
                  messageId: message.id,
                  fromUserId: userId,
                  text: message.text,
                },
              });
            }

            if (convFull.type === 'direct' && otherIds.length === 1) {
              const peerId = otherIds[0]!;
              const biz = await BusinessProfile.findOne({ userId: peerId, enabled: true }).lean();
              const autoText = biz?.awayMode
                ? biz.awayMessage
                : biz?.greetingMessage;
              if (biz && autoText) {
                const cdKey = `biz:autoreply:${peerId}:${userId}`;
                const claimed = await redis.set(cdKey, '1', 'EX', 12 * 60 * 60, 'NX');
                if (claimed === 'OK') {
                  const { message: autoMsg } = await messageService.create({
                    conversationId: convId,
                    senderId: peerId,
                    clientId: crypto.randomUUID(),
                    type: 'text',
                    text: autoText,
                  });
                  emitter.toConversation(convId, 'message:new', autoMsg);
                }
              }
            }
          })().catch(() => undefined);
          if (onMessage) {
            Promise.resolve()
              .then(() => onMessage(convId, message))
              .catch((err: unknown) => {
                logger?.error(
                  { err, conversationId: convId, messageId: message.id },
                  'onMessage hook failed',
                );
              });
          }
        }
      } catch (err) {
        logger?.error({ err, userId, socketId: socket.id }, 'Failed to handle message:send');
        safeAck({ ok: false, error: 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('message:edit', (payload, ack) => {
    const safeAck = (res: SimpleMessageAckResult) => {
      if (typeof ack === 'function') ack(res);
    };
    void (async () => {
      try {
        const rate = await consumeRateLimit(redis, `rl:msgmut:${userId}`, 30, 10);
        if (!rate.allowed) {
          safeAck({ ok: false, error: 'RATE_LIMITED' });
          return;
        }
        const parsed = editMessageSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        await conversationService.assertMember(parsed.data.conversationId, userId);
        const updated = await messageService.editMessage(
          userId,
          parsed.data.conversationId,
          parsed.data.messageId,
          parsed.data.text,
        );
        emitter.toConversation(updated.conversationId, 'message:updated', updated);
        safeAck({ ok: true, message: updated });
      } catch (err) {
        safeAck({ ok: false, error: err instanceof HttpError ? err.code : 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('message:delete', (payload, ack) => {
    const safeAck = (res: SimpleMessageAckResult) => {
      if (typeof ack === 'function') ack(res);
    };
    void (async () => {
      try {
        const parsed = deleteMessageSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        await conversationService.assertMember(parsed.data.conversationId, userId);
        const updated = await messageService.deleteMessage(
          userId,
          parsed.data.conversationId,
          parsed.data.messageId,
        );
        emitter.toConversation(updated.conversationId, 'message:updated', updated);
        safeAck({ ok: true, message: updated });
      } catch (err) {
        safeAck({ ok: false, error: err instanceof HttpError ? err.code : 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('message:react', (payload, ack) => {
    const safeAck = (res: SimpleMessageAckResult) => {
      if (typeof ack === 'function') ack(res);
    };
    void (async () => {
      try {
        const rate = await consumeRateLimit(redis, `rl:msgmut:${userId}`, 40, 10);
        if (!rate.allowed) {
          safeAck({ ok: false, error: 'RATE_LIMITED' });
          return;
        }
        const parsed = reactMessageSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        await conversationService.assertMember(parsed.data.conversationId, userId);
        const updated = await messageService.toggleReaction(
          userId,
          parsed.data.conversationId,
          parsed.data.messageId,
          parsed.data.emoji,
        );
        emitter.toConversation(updated.conversationId, 'message:updated', updated);
        safeAck({ ok: true, message: updated });
      } catch (err) {
        safeAck({ ok: false, error: err instanceof HttpError ? err.code : 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('poll:vote', (payload, ack) => {
    const safeAck = (res: SimpleMessageAckResult) => {
      if (typeof ack === 'function') ack(res);
    };
    void (async () => {
      try {
        const parsed = pollVoteSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        await conversationService.assertMember(parsed.data.conversationId, userId);
        const updated = await messageService.votePoll(
          userId,
          parsed.data.conversationId,
          parsed.data.messageId,
          parsed.data.optionId,
        );
        emitter.toConversation(updated.conversationId, 'message:updated', updated);
        safeAck({ ok: true, message: updated });
      } catch (err) {
        safeAck({ ok: false, error: err instanceof HttpError ? err.code : 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('message:reveal', (payload, ack) => {
    const safeAck = (res: SimpleMessageAckResult) => {
      if (typeof ack === 'function') ack(res);
    };
    void (async () => {
      try {
        const parsed = revealMessageSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        await conversationService.assertMember(parsed.data.conversationId, userId);
        const updated = await messageService.revealEphemeral(
          userId,
          parsed.data.conversationId,
          parsed.data.messageId,
        );
        if (updated.newlyRevealed) {
          emitter.toConversation(updated.conversationId, 'message:updated', updated);
        }
        safeAck({ ok: true, message: updated });
      } catch (err) {
        safeAck({ ok: false, error: err instanceof HttpError ? err.code : 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('message:delivered', (payload) => {
    void (async () => {
      try {
        const parsed = messageDeliveredSchema.safeParse(payload);
        if (!parsed.success) return;

        const convOid = tryParseObjectId(parsed.data.conversationId);
        const userOid = tryParseObjectId(userId);
        if (!convOid || !userOid) return;
        const convId = convOid.toString();

        const dedupedIds = new Map<string, Types.ObjectId>();
        for (const rawId of parsed.data.messageIds) {
          const oid = tryParseObjectId(rawId);
          if (oid) {
            dedupedIds.set(oid.toString(), oid);
          }
        }
        const validIds = Array.from(dedupedIds.values());
        if (validIds.length === 0) return;

        try {
          await conversationService.assertMember(convId, userId);
        } catch {
          return;
        }

        const filter = {
          _id: { $in: validIds },
          conversationId: convOid,
          senderId: { $ne: userOid, $type: 'objectId' as const },
          deliveredTo: { $ne: userOid },
        };

        const candidates = await Message.find(filter).select({ _id: 1, senderId: 1 }).lean();
        if (candidates.length === 0) return;

        const candidateIds = candidates.map((doc) => doc._id);
        const updateRes = await Message.updateMany(
          {
            _id: { $in: candidateIds },
            conversationId: convOid,
            senderId: { $ne: userOid, $type: 'objectId' as const },
            deliveredTo: { $ne: userOid },
          },
          { $addToSet: { deliveredTo: userOid } },
        );
        if (updateRes.modifiedCount === 0) return;

        await Conversation.updateOne(
          {
            _id: convOid,
            'lastMessage.id': { $in: candidateIds },
          },
          { $addToSet: { 'lastMessage.deliveredTo': userOid } },
          { timestamps: false },
        );

        const bySender = new Map<string, string[]>();
        for (const doc of candidates) {
          if (!doc.senderId) continue;
          const senderId = doc.senderId.toString();
          const list = bySender.get(senderId);
          if (list) {
            list.push(doc._id.toString());
          } else {
            bySender.set(senderId, [doc._id.toString()]);
          }
        }

        for (const [senderId, messageIds] of bySender) {
          emitter.toUser(senderId, 'message:delivered', {
            conversationId: convId,
            messageIds,
            userId,
          });
        }
      } catch (err) {
        logger?.error({ err, userId, socketId: socket.id }, 'Failed to handle message:delivered');
      }
    })();
  });

  socket.on('message:read', (payload) => {
    void (async () => {
      try {
        const parsed = readSchema.safeParse(payload);
        if (!parsed.success) return;

        const convOid = tryParseObjectId(parsed.data.conversationId);
        const msgOid = tryParseObjectId(parsed.data.messageId);
        const userOid = tryParseObjectId(userId);
        if (!convOid || !msgOid || !userOid) return;
        const convId = convOid.toString();
        const msgId = msgOid.toString();

        try {
          await conversationService.assertMember(convId, userId);
        } catch {
          return;
        }

        const exists = await Message.exists({ _id: msgOid, conversationId: convOid });
        if (!exists) return;

        const updated = await Conversation.findOneAndUpdate(
          {
            _id: convOid,
            members: {
              $elemMatch: {
                userId: userOid,
                $or: [
                  { lastReadMessageId: null },
                  { lastReadMessageId: { $exists: false } },
                  { lastReadMessageId: { $lt: msgOid } },
                ],
              },
            },
          },
          {
            $set: {
              'members.$.lastReadMessageId': msgOid,
              'members.$.markedUnread': false,
            },
          },
          { new: true, timestamps: false },
        );

        if (!updated) return;

        const actorDoc = await User.findById(userOid, { 'privacy.sendReadReceipts': 1 }).lean();
        if (actorDoc?.privacy?.sendReadReceipts === false) {
          return;
        }

        emitter.toConversation(convId, 'message:read', {
          conversationId: convId,
          messageId: msgId,
          userId,
        });
      } catch (err) {
        logger?.error({ err, userId, socketId: socket.id }, 'Failed to handle message:read');
      }
    })();
  });
}
