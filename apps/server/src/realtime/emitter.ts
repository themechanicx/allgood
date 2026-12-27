import type { AppServer, RealtimeEmitter } from './types.js';

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function conversationRoom(conversationId: string): string {
  return `conv:${conversationId}`;
}

export function createSocketEmitter(io: AppServer): RealtimeEmitter {
  return {
    toUser(userId, event, ...args) {
      io.to(userRoom(userId)).emit(event, ...(args as never));
    },
    toConversation(conversationId, event, ...args) {
      io.to(conversationRoom(conversationId)).emit(event, ...(args as never));
    },
    async joinConversation(userIds, conversationId) {
      const room = conversationRoom(conversationId);
      for (const uid of userIds) {
        io.in(userRoom(uid)).socketsJoin(room);
      }
    },
    async leaveConversation(userId, conversationId) {
      io.in(userRoom(userId)).socketsLeave(conversationRoom(conversationId));
    },
  };
}
