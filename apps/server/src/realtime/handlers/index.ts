import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { MessageService } from '../../modules/messages/message.service.js';
import type { SocketHandlerContext } from '../io.js';
import type { AppSocket } from '../types.js';
import {
  registerMessageHandlers,
  type MessageHandlerContext,
  type OnMessageHook,
} from './message.handlers.js';
import {
  registerTypingHandlers,
  type TypingHandlerContext,
  type TypingTimerEntry,
} from './typing.handlers.js';

export interface RegisterRealtimeHandlersDeps {
  redis: Redis;
  messageService: MessageService;
  logger?: Logger;
  onMessage?: OnMessageHook;
  typingTimeoutMs?: number;
}

export function registerRealtimeHandlers(
  deps: RegisterRealtimeHandlersDeps,
): (socket: AppSocket, ctx: SocketHandlerContext) => void {
  const typingTimers = new Map<string, TypingTimerEntry>();

  return (socket, ctx) => {
    registerMessageHandlers(socket, {
      ...ctx,
      redis: deps.redis,
      messageService: deps.messageService,
      logger: deps.logger,
      onMessage: deps.onMessage,
    });
    registerTypingHandlers(socket, {
      ...ctx,
      logger: deps.logger,
      typingTimeoutMs: deps.typingTimeoutMs,
      timers: typingTimers,
    });
  };
}

export { registerMessageHandlers, registerTypingHandlers };
export type { MessageHandlerContext, OnMessageHook, TypingHandlerContext, TypingTimerEntry };
