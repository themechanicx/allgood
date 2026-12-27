import type { ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import type { Server, Socket } from 'socket.io';

export interface SocketData {
  userId: string;
}

export type AppServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export interface PresenceDisconnectResult {
  wentOffline: boolean;
  lastSeen: Date | null;
}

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
  disconnectWithTimestamp?(userId: string): Promise<PresenceDisconnectResult>;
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
    async disconnectWithTimestamp() {
      return { wentOffline: false, lastSeen: null };
    },
    async isOnline(userIds: string[]) {
      return Object.fromEntries(userIds.map((id) => [id, false]));
    },
  };
}
