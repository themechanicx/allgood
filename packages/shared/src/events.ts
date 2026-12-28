import type {
  CallActionInput,
  CallCollabInput,
  CallIceInput,
  CallInviteInput,
  CallKind,
  CallMediaStateInput,
  CallRejectInput,
  CallSdpInput,
  DeleteMessageInput,
  EditMessageInput,
  MessageDeliveredInput,
  PollVoteInput,
  ReactMessageInput,
  ReadInput,
  RevealMessageInput,
  SendMessageInput,
  TypingInput,
} from './schemas.js';

export interface PrivacySettingsDTO {
  showLastSeen: 'everyone' | 'contacts' | 'nobody';
  sendReadReceipts: boolean;
}

export interface DeviceSessionDTO {
  id: string;
  deviceLabel: string;
  userAgent: string;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface ReportDTO {
  id: string;
  targetType: 'user' | 'message' | 'conversation';
  targetId: string;
  reason: 'spam' | 'harassment' | 'inappropriate' | 'scam' | 'other';
  details: string;
  status: 'open' | 'reviewed';
  createdAt: string;
}

export interface LocationDTO {
  latitude: number;
  longitude: number;
  label?: string | null;
}

export interface ContactCardDTO {
  userId: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
}

export interface StickerDTO {
  packId: string;
  stickerId: string;
  emoji: string;
  label: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  bio?: string | null;
  privacy?: PrivacySettingsDTO;
  lastSeen: string | null;
  isDemo: boolean;
  online?: boolean;
  isBot?: boolean;
  isGuest?: boolean;
}

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'file'
  | 'audio'
  | 'poll'
  | 'location'
  | 'contact'
  | 'sticker'
  | 'call'
  | 'system';

export interface AttachmentDTO {
  key: string;
  url: string;
  name: string;
  size: number;
  mime: string;
  durationSec?: number;
}

export interface ReactionGroupDTO {
  emoji: string;
  userIds: string[];
}

export interface ReplyPreviewDTO {
  id: string;
  senderId: string | null;
  type: MessageType;
  text: string;
  attachmentName?: string | null;
  deleted?: boolean;
}

export interface PollOptionDTO {
  id: string;
  text: string;
  voterIds: string[];
}

export interface PollDTO {
  question: string;
  options: PollOptionDTO[];
  allowMultiple: boolean;
}

export interface CallInfoDTO {
  callId: string;
  kind: CallKind;
  status: 'completed' | 'missed' | 'declined' | 'canceled';
  durationSec: number;
  participantIds: string[];
}

export interface EphemeralDTO {
  ttlSeconds: number;
  expiresAt: string | null;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  senderId: string | null;
  type: MessageType;
  text: string;
  clientId: string;
  createdAt: string;
  deliveredTo: string[];
  attachment?: AttachmentDTO | null;
  replyTo?: ReplyPreviewDTO | null;
  reactions?: ReactionGroupDTO[];
  editedAt?: string | null;
  deletedAt?: string | null;
  poll?: PollDTO | null;
  callInfo?: CallInfoDTO | null;
  ephemeral?: EphemeralDTO | null;
  silent?: boolean;
  starredByMe?: boolean;
  forwarded?: boolean;
  location?: LocationDTO | null;
  contactCard?: ContactCardDTO | null;
  sticker?: StickerDTO | null;
}

export interface ScheduledMessageDTO {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  silent: boolean;
  scheduledFor: string;
  status: 'pending' | 'sent' | 'cancelled';
  createdAt: string;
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
  pinnedMessage?: MessageDTO | null;
  isEphemeralRoom?: boolean;
  roomCode?: string | null;
  expiresAt?: string | null;
  markedUnread?: boolean;
  blockedByMe?: boolean;
  blockedByOther?: boolean;
}

export interface CallMediaStateDTO {
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
}

export interface CallParticipantDTO {
  userId: string;
  name: string;
  avatarUrl: string | null;
  mediaState: CallMediaStateDTO;
}

export interface CallCalleeDTO {
  userId: string;
  name: string;
  avatarUrl: string | null;
  online: boolean;
}

export interface ActiveCallDTO {
  callId: string;
  conversationId: string;
  kind: CallKind;
  initiatorId: string;
  participants: CallParticipantDTO[];
  startedAt: string;
  connectedAt: string | null;
  maxParticipants: number;
  conversationType?: ConversationType;
  conversationName?: string | null;
  ringingTargets?: CallCalleeDTO[];
}

export interface IceServerDTO {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface RoomInfoDTO {
  code: string;
  name: string;
  memberCount: number;
  requiresPasscode: boolean;
  expiresAt: string;
}

export type SendMessageAckResult = { ok: true; message: MessageDTO } | { ok: false; error: string };
export type SendMessageAck = (res: SendMessageAckResult) => void;

export type SimpleMessageAckResult =
  | { ok: true; message?: MessageDTO }
  | { ok: false; error: string };
export type SimpleMessageAck = (res: SimpleMessageAckResult) => void;

export type CallAckResult = { ok: true; call: ActiveCallDTO } | { ok: false; error: string };
export type CallAck = (res: CallAckResult) => void;

export interface ClientToServerEvents {
  'message:send': (payload: SendMessageInput, ack: SendMessageAck) => void;
  'message:edit': (payload: EditMessageInput, ack?: SimpleMessageAck) => void;
  'message:delete': (payload: DeleteMessageInput, ack?: SimpleMessageAck) => void;
  'message:react': (payload: ReactMessageInput, ack?: SimpleMessageAck) => void;
  'message:reveal': (payload: RevealMessageInput, ack?: SimpleMessageAck) => void;
  'poll:vote': (payload: PollVoteInput, ack?: SimpleMessageAck) => void;
  'message:delivered': (payload: MessageDeliveredInput) => void;
  'message:read': (payload: ReadInput) => void;
  typing: (payload: TypingInput) => void;
  'call:invite': (payload: CallInviteInput, ack: CallAck) => void;
  'call:accept': (payload: CallActionInput, ack: CallAck) => void;
  'call:reject': (payload: CallRejectInput) => void;
  'call:offer': (payload: CallSdpInput) => void;
  'call:answer': (payload: CallSdpInput) => void;
  'call:ice': (payload: CallIceInput) => void;
  'call:media-state': (payload: CallMediaStateInput) => void;
  'call:collab': (payload: CallCollabInput) => void;
  'call:end': (payload: CallActionInput) => void;
}

export interface ServerToClientEvents {
  'message:new': (payload: MessageDTO) => void;
  'message:updated': (payload: MessageDTO) => void;
  'message:burned': (payload: { conversationId: string; messageId: string }) => void;
  'message:delivered': (payload: {
    conversationId: string;
    messageIds: string[];
    userId: string;
  }) => void;
  'message:read': (payload: { conversationId: string; messageId: string; userId: string }) => void;
  typing: (payload: { conversationId: string; userId: string; isTyping: boolean }) => void;
  presence: (payload: { userId: string; online: boolean; lastSeen: string | null }) => void;
  'user:updated': (payload: PublicUser) => void;
  'conversation:new': (payload: ConversationDTO) => void;
  'conversation:updated': (payload: ConversationDTO) => void;
  'conversation:removed': (payload: { conversationId: string }) => void;
  'call:incoming': (payload: ActiveCallDTO) => void;
  'call:participant-joined': (payload: {
    callId: string;
    conversationId: string;
    participant: CallParticipantDTO;
    participants: CallParticipantDTO[];
  }) => void;
  'call:participant-left': (payload: {
    callId: string;
    conversationId: string;
    userId: string;
  }) => void;
  'call:offer': (payload: { callId: string; fromUserId: string; sdp: CallSdpInput['sdp'] }) => void;
  'call:answer': (payload: {
    callId: string;
    fromUserId: string;
    sdp: CallSdpInput['sdp'];
  }) => void;
  'call:ice': (payload: {
    callId: string;
    fromUserId: string;
    candidate: CallIceInput['candidate'];
  }) => void;
  'call:media-state': (payload: {
    callId: string;
    userId: string;
    mediaState: CallMediaStateDTO;
  }) => void;
  'call:collab': (payload: {
    callId: string;
    fromUserId: string;
    kind: CallCollabInput['kind'];
    payload: unknown;
  }) => void;
  'call:full': (payload: { callId: string; conversationId: string }) => void;
  'call:ended': (payload: {
    callId: string;
    conversationId: string;
    reason: 'ended' | 'declined' | 'missed' | 'canceled';
  }) => void;
}
