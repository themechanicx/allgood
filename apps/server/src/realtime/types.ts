import type { ServerToClientEvents } from '@chat/shared';

export interface RealtimeEmitter {
  toUser<E extends keyof ServerToClientEvents>(
    userId: string,
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ): void;
  toConversation<E extends keyof ServerToClientEvents>(
    conversationId: string,
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ): void;
  joinConversation(userIds: string[], conversationId: string): Promise<void>;
  leaveConversation(userId: string, conversationId: string): Promise<void>;
}

export interface PresenceService {
  connect(userId: string): Promise<boolean>;
  disconnect(userId: string): Promise<boolean>;
  isOnline(userIds: string[]): Promise<Record<string, boolean>>;
}

export function createNoopEmitter(): RealtimeEmitter {
  return {
    toUser() {},
    toConversation() {},
    async joinConversation() {},
    async leaveConversation() {},
  };
}

export function createNoopPresence(): PresenceService {
  return {
    async connect() {
      return false;
    },
    async disconnect() {
      return false;
    },
    async isOnline(userIds: string[]) {
      return Object.fromEntries(userIds.map((id) => [id, false]));
    },
  };
}
