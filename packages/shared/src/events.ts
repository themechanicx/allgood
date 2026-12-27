import type { MessageDeliveredInput, ReadInput, SendMessageInput, TypingInput } from './schemas.js';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  lastSeen: string | null;
  isDemo: boolean;
  online?: boolean;
  isBot?: boolean;
}

export type MessageType = 'text' | 'system';

export interface MessageDTO {
  id: string;
  conversationId: string;
  senderId: string | null;
  type: MessageType;
  text: string;
  clientId: string;
  createdAt: string;
  deliveredTo: string[];
}

export type ConversationMemberRole = 'admin' | 'member';

export interface ConversationMemberDTO {
  user: PublicUser;
  role: ConversationMemberRole;
  lastReadMessageId: string | null;
  joinedAt: string;
}

export type ConversationType = 'direct' | 'group';

export interface ConversationDTO {
  id: string;
  type: ConversationType;
  name: string | null;
  avatarUrl: string | null;
  members: ConversationMemberDTO[];
  lastMessage: MessageDTO | null;
  updatedAt: string;
  unreadCount: number;
}

export type SendMessageAckResult = { ok: true; message: MessageDTO } | { ok: false; error: string };

export type SendMessageAck = (res: SendMessageAckResult) => void;

export interface ClientToServerEvents {
  'message:send': (payload: SendMessageInput, ack: SendMessageAck) => void;
  'message:delivered': (payload: MessageDeliveredInput) => void;
  'message:read': (payload: ReadInput) => void;
  typing: (payload: TypingInput) => void;
}

export interface ServerToClientEvents {
  'message:new': (payload: MessageDTO) => void;
  'message:delivered': (payload: {
    conversationId: string;
    messageIds: string[];
    userId: string;
  }) => void;
  'message:read': (payload: { conversationId: string; messageId: string; userId: string }) => void;
  typing: (payload: { conversationId: string; userId: string; isTyping: boolean }) => void;
  presence: (payload: { userId: string; online: boolean; lastSeen: string | null }) => void;
  'conversation:new': (payload: ConversationDTO) => void;
  'conversation:updated': (payload: ConversationDTO) => void;
  'conversation:removed': (payload: { conversationId: string }) => void;
}
