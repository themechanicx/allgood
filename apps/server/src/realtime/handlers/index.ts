import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { CallService } from '../../modules/calls/call.service.js';
import type { MessageService } from '../../modules/messages/message.service.js';
import type { SocketHandlerContext } from '../io.js';
import type { AppSocket } from '../types.js';
import { registerCallHandlers, type CallHandlerContext } from './call.handlers.js';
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
  callService?: CallService;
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
    if (deps.callService) {
      registerCallHandlers(socket, {
        ...ctx,
        redis: deps.redis,
        callService: deps.callService,
        logger: deps.logger,
      });
    }
  };
}

export { registerCallHandlers, registerMessageHandlers, registerTypingHandlers };
export type {
  CallHandlerContext,
  MessageHandlerContext,
  OnMessageHook,
  TypingHandlerContext,
  TypingTimerEntry,
};
