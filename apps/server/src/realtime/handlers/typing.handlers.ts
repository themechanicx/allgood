import { typingSchema } from '@chat/shared';
import type { Logger } from 'pino';
import { parseObjectId } from '../../modules/messages/message.service.js';
import { conversationRoom, userRoom } from '../emitter.js';
import type { SocketHandlerContext } from '../io.js';
import type { AppSocket } from '../types.js';

export const DEFAULT_TYPING_TIMEOUT_MS = 5000;

export interface TypingTimerEntry {
  timer: ReturnType<typeof setTimeout>;
  socketId: string;
  conversationId: string;
  userId: string;
}

export interface TypingHandlerContext extends SocketHandlerContext {
  logger?: Logger;
  typingTimeoutMs?: number;
  timers?: Map<string, TypingTimerEntry>;
  latestSeqByConv?: Map<string, number>;
}

function tryNormalizeObjectId(value: string): string | null {
  try {
    return parseObjectId(value).toString();
  } catch {
    return null;
  }
}

export function registerTypingHandlers(socket: AppSocket, ctx: TypingHandlerContext): void {
  const { userId, io, conversationService, logger } = ctx;
  const typingTimeoutMs = ctx.typingTimeoutMs ?? DEFAULT_TYPING_TIMEOUT_MS;
  const timers = ctx.timers ?? new Map<string, TypingTimerEntry>();
  const latestSeqByConv = ctx.latestSeqByConv ?? new Map<string, number>();
  let nextSeq = 0;
  let disconnected = false;

  const emitTyping = (conversationId: string, isTyping: boolean, mode?: 'typing' | 'recording'): void => {
    io.to(conversationRoom(conversationId))
      .except(userRoom(userId))
      .emit('typing', { conversationId, userId, isTyping, ...(mode ? { mode } : {}) });
  };

  socket.on('typing', (payload) => {
    void (async () => {
      let convId: string | null = null;
      let seq = 0;
      try {
        const parsed = typingSchema.safeParse(payload);
        if (!parsed.success) return;

        convId = tryNormalizeObjectId(parsed.data.conversationId);
        if (!convId) return;

        seq = ++nextSeq;
        latestSeqByConv.set(convId, seq);

        try {
          await conversationService.assertMember(convId, userId);
        } catch {
          return;
        }

        if (disconnected || latestSeqByConv.get(convId) !== seq) {
          return;
        }

        const key = `${convId}:${userId}`;
        const existing = timers.get(key);
        if (existing) {
          clearTimeout(existing.timer);
          timers.delete(key);
        }

        if (parsed.data.isTyping) {
          emitTyping(convId, true, parsed.data.mode);
          const resolvedConvId = convId;
          const timer = setTimeout(() => {
            const current = timers.get(key);
            if (current && current.timer === timer) {
              timers.delete(key);
              io.to(conversationRoom(resolvedConvId))
                .except(userRoom(userId))
                .emit('typing', { conversationId: resolvedConvId, userId, isTyping: false });
            }
          }, typingTimeoutMs);
          timer.unref?.();
          timers.set(key, {
            timer,
            socketId: socket.id,
            conversationId: convId,
            userId,
          });
        } else {
          emitTyping(convId, false);
        }
      } catch (err) {
        logger?.error({ err, userId, socketId: socket.id }, 'Failed to handle typing');
      } finally {
        if (convId !== null && latestSeqByConv.get(convId) === seq) {
          latestSeqByConv.delete(convId);
        }
      }
    })();
  });

  socket.on('disconnect', () => {
    disconnected = true;
    latestSeqByConv.clear();
    for (const [key, entry] of Array.from(timers.entries())) {
      if (entry.socketId === socket.id) {
        clearTimeout(entry.timer);
        timers.delete(key);
        io.to(conversationRoom(entry.conversationId))
          .except(userRoom(entry.userId))
          .emit('typing', {
            conversationId: entry.conversationId,
            userId: entry.userId,
            isTyping: false,
          });
      }
    }
  });
}
