import crypto from 'node:crypto';
import type { MessageDTO } from '@chat/shared';
import mongoose from 'mongoose';
import type { Logger } from 'pino';
import type { RealtimeEmitter } from '../../realtime/types.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { MessageService } from '../messages/message.service.js';
import { User } from '../users/user.model.js';

const CANNED_REPLIES = [
  'Got it! Real-time delivery looks solid on my end.',
  "Echo Bot checking in — try opening Demo Friend's tab to test read receipts too!",
  'Message received loud and clear.',
  'Nice! Typing indicators and instant sync are working smoothly.',
  'Still here and listening. Send another message anytime!',
] as const;

export interface DemoBotDeps {
  emitter: RealtimeEmitter;
  messageService: MessageService;
  enabled: boolean;
  delayMs?: number;
  typingMs?: number;
  logger?: Logger;
}

export interface DemoBot {
  onMessage(conversationId: string, message: MessageDTO): Promise<void>;
  stop(): void;
}

export function createDemoBot({
  emitter,
  messageService,
  enabled,
  delayMs = 1200,
  logger,
}: DemoBotDeps): DemoBot {
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  let replyIndex = 0;
  let stopped = false;

  async function onMessage(conversationId: string, message: MessageDTO): Promise<void> {
    if (!enabled || stopped || message.type !== 'text' || !message.senderId) {
      return;
    }
    if (!mongoose.isValidObjectId(conversationId)) {
      return;
    }

    const conv = await Conversation.findById(conversationId).select({ members: 1 }).lean();
    if (!conv || stopped) {
      return;
    }

    const memberIds = conv.members.map((m) => m.userId);
    const users = await User.find({ _id: { $in: memberIds } })
      .select({ _id: 1, isBot: 1, isDemo: 1 })
      .lean();
    if (stopped) {
      return;
    }

    const bot = users.find((u) => u.isBot);
    if (!bot) {
      return;
    }

    const botId = bot._id.toString();
    if (message.senderId === botId) {
      return;
    }

    const sender = users.find((u) => u._id.toString() === message.senderId);
    if (!sender || !sender.isDemo || sender.isBot) {
      return;
    }

    const replyText = CANNED_REPLIES[replyIndex % CANNED_REPLIES.length]!;
    replyIndex = (replyIndex + 1) % CANNED_REPLIES.length;

    emitter.toConversation(conversationId, 'typing', {
      conversationId,
      userId: botId,
      isTyping: true,
    });

    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      if (stopped) {
        return;
      }

      void (async () => {
        try {
          emitter.toConversation(conversationId, 'typing', {
            conversationId,
            userId: botId,
            isTyping: false,
          });

          const { message: botMessage, created } = await messageService.create({
            conversationId,
            senderId: botId,
            clientId: crypto.randomUUID(),
            text: replyText,
            type: 'text',
          });

          if (created && !stopped) {
            emitter.toConversation(conversationId, 'message:new', botMessage);
          }
        } catch (err) {
          logger?.error({ err, conversationId, botId }, 'Demo bot failed to send reply');
        }
      })();
    }, delayMs);

    timer.unref?.();
    pendingTimers.add(timer);
  }

  function stop(): void {
    stopped = true;
    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }
    pendingTimers.clear();
  }

  return {
    onMessage,
    stop,
  };
}
