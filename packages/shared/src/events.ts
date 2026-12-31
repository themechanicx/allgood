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
  profilePhoto?: 'everyone' | 'contacts' | 'nobody';
  about?: 'everyone' | 'contacts' | 'nobody';
  groupAdd?: 'everyone' | 'contacts' | 'nobody';
  silenceUnknownCallers?: boolean;
  relayCallsOnly?: boolean;
  disableLinkPreviews?: boolean;
  hideMessagePreview?: boolean;
  defaultSecretChats?: boolean;
  scamShieldEnabled?: boolean;
  blockUnknownScreenShare?: boolean;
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
  targetType: 'user' | 'message' | 'conversation' | 'story' | 'channel';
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
  liveUntil?: string | null;
  updatedAt?: string | null;
}

export interface EventRsvpsDTO {
  going: string[];
  maybe: string[];
  declined: string[];
  plusOnes?: string[];
}

export interface EventDTO {
  title: string;
  startsAt: string;
  endsAt?: string | null;
  allowGuests?: boolean;
  location?: string | null;
  description?: string | null;
  rsvps: EventRsvpsDTO;
}

export interface VaultCaptureAlertDTO {
  userId: string;
  userName: string;
  reason: 'screenshot_key' | 'visibility_hidden' | 'context_menu' | 'copy_attempt';
  at: string;
}

export interface VaultDTO {
  spotlightMode: boolean;
  watermark: boolean;
  maxViews: number | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason?: 'sender_revoked' | 'capture_locked' | null;
  lockOnCapture: boolean;
  viewCount: number;
  captureAlerts: VaultCaptureAlertDTO[];
}

export interface ScamAlertEventDTO {
  fromUserId: string;
  fromUserName: string;
  source: 'call' | 'message';
  category: 'digital_arrest' | 'otp_remote_access' | 'upi_payment_trap' | 'malicious_link';
  score: number;
  signals: string[];
  excerpt: string;
  conversationId: string | null;
  createdAt: string;
}

export interface MessageRevisionDTO {
  text: string;
  editedAt: string;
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
  phone?: string | null;
  websiteLink?: string | null;
  username?: string | null;
  avatarUrl: string | null;
  bio?: string | null;
  privacy?: PrivacySettingsDTO;
  chatFolders?: string[];
  lastSeen: string | null;
  isDemo: boolean;
  online?: boolean;
  isBot?: boolean;
  isGuest?: boolean;
  hasTwoStepPin?: boolean;
  passkeyCount?: number;
  guardianUserId?: string | null;
  guardianName?: string | null;
}

export interface AuthProvidersDTO {
  google: {
    enabled: boolean;
    clientId: string | null;
  };
}

export interface PhoneInviteDTO {
  id: string;
  phone: string;
  displayName: string | null;
  inviteUrl: string;
  status: 'pending' | 'accepted';
  createdAt: string;
}

export type AddContactByPhoneResultDTO =
  | {
      exists: true;
      user: PublicUser;
      alreadyContact: boolean;
    }
  | {
      exists: false;
      phone: string;
      invite: PhoneInviteDTO;
    };

export interface LookupPhonesResultDTO {
  matched: PublicUser[];
  unmatchedPhones: string[];
}

export interface CallHistoryItemDTO {
  messageId: string;
  callId: string;
  conversationId: string;
  conversationType: ConversationType;
  conversationName: string | null;
  peer: PublicUser | null;
  kind: CallKind;
  status: 'completed' | 'missed' | 'declined' | 'canceled';
  direction: 'incoming' | 'outgoing';
  durationSec: number;
  createdAt: string;
}

export interface BackupCountsDTO {
  conversations: number;
  messages: number;
  contacts: number;
  pendingInvites: number;
  starredMessages: number;
}

export interface BackupStatusDTO {
  cloudSynced: boolean;
  isDemo: boolean;
  autoBackup: 'off' | 'daily' | 'weekly';
  lastBackupAt: string | null;
  sizeBytes: number;
  counts: BackupCountsDTO;
}

export interface BackupExportDTO {
  version: 1;
  exportedAt: string;
  profile: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    username: string | null;
    bio: string | null;
    websiteLink: string | null;
    privacy: PrivacySettingsDTO;
  };
  contacts: Array<{
    userId: string;
    name: string;
    phone: string | null;
    email: string | null;
    username: string | null;
  }>;
  pendingInvites: Array<{
    phone: string;
    displayName: string | null;
    status: 'pending' | 'accepted';
  }>;
  starredMessageIds: string[];
  conversations: Array<{
    conversationId: string;
    type: ConversationType;
    name: string | null;
    memberIds: string[];
    updatedAt: string;
    messages: Array<{
      id: string;
      senderId: string | null;
      type: MessageType;
      text: string;
      createdAt: string;
    }>;
  }>;
}

export interface RestoreBackupResultDTO {
  ok: true;
  restoredContacts: number;
  restoredInvites: number;
  restoredStarred: number;
  profileUpdated: boolean;
}

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'file'
  | 'audio'
  | 'poll'
  | 'checklist'
  | 'event'
  | 'location'
  | 'contact'
  | 'sticker'
  | 'call'
  | 'system';

export interface ChecklistItemDTO {
  id: string;
  text: string;
  done: boolean;
  doneBy?: string | null;
}

export interface ChecklistDTO {
  title: string;
  items: ChecklistItemDTO[];
}

export interface LinkPreviewDTO {
  url: string;
  title: string;
  description?: string | null;
  image?: string | null;
  siteName?: string | null;
}

export interface MessageReminderDTO {
  id: string;
  conversationId: string;
  messageId: string;
  messagePreview: string;
  note: string;
  remindAt: string;
  status: 'pending' | 'sent' | 'cancelled';
  createdAt: string;
}

export interface AttachmentDTO {
  key: string;
  url: string;
  name: string;
  size: number;
  mime: string;
  durationSec?: number;
  isVideoNote?: boolean;
  transcript?: string | null;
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

export interface DeviceKeyDTO {
  id: string;
  userId: string;
  deviceId: string;
  deviceLabel: string;
  publicKeyJwk: {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
  };
  fingerprint: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface EncryptedPayloadDTO {
  version: 1;
  alg: 'ECDH-P256-HKDF-AES256GCM';
  senderDeviceId: string;
  senderPublicKeyJwk: {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
  };
  recipientDeviceId: string;
  recipientPublicKeyJwk: {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
  };
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

export interface AuditLogDTO {
  id: string;
  action: string;
  meta: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface InlineButtonDTO {
  text: string;
  callbackData?: string;
  url?: string;
}

export interface BotCommandDTO {
  command: string;
  description: string;
}

export interface BotDTO {
  id: string;
  botUserId: string;
  ownerId: string;
  name: string;
  username: string;
  description: string;
  webhookUrl: string | null;
  commands: BotCommandDTO[];
  permissions: string[];
  isPublic: boolean;
  isSuspended: boolean;
  messagesSent: number;
  createdAt: string;
}

export interface MiniAppDTO {
  id: string;
  slug: string;
  ownerId: string | null;
  name: string;
  description: string;
  url: string;
  permissions: string[];
  isBuiltIn: boolean;
  launchesCount: number;
  createdAt: string;
}

export interface MiniAppLaunchDTO {
  app: MiniAppDTO;
  launchUrl: string;
  payload: {
    appId: string;
    userId: string;
    name?: string;
    theme: string;
    exp: number;
    sig: string;
  };
}

export interface CatalogItemDTO {
  id: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  inStock: boolean;
}

export interface QuickReplyDTO {
  shortcut: string;
  text: string;
}

export interface CustomerLabelDTO {
  id: string;
  name: string;
  color: string;
}

export interface AppointmentDTO {
  id: string;
  customerId: string;
  customerName: string;
  startsAt: string;
  note: string;
  status: 'requested' | 'confirmed' | 'cancelled';
  createdAt: string;
}

export interface BusinessProfileDTO {
  userId: string;
  enabled: boolean;
  businessName: string;
  category: string;
  description: string;
  website: string;
  hours: string;
  greetingMessage: string;
  awayMessage: string;
  awayMode: boolean;
  quickReplies: QuickReplyDTO[];
  labels: CustomerLabelDTO[];
  conversationLabels: Record<string, string[]>;
  catalog: CatalogItemDTO[];
  appointments: AppointmentDTO[];
}

export interface AiStatusDTO {
  enabled: boolean;
  provider: 'gemini';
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
  checklist?: ChecklistDTO | null;
  viewOnce?: boolean;
  viewOnceState?: 'unopened' | 'opened' | 'sent' | null;
  viewedBy?: string[];
  vault?: VaultDTO | null;
  callInfo?: CallInfoDTO | null;
  ephemeral?: EphemeralDTO | null;
  silent?: boolean;
  starredByMe?: boolean;
  forwarded?: boolean;
  location?: LocationDTO | null;
  contactCard?: ContactCardDTO | null;
  sticker?: StickerDTO | null;
  event?: EventDTO | null;
  sequence?: number;
  revisions?: MessageRevisionDTO[];
  encryptedPayload?: EncryptedPayloadDTO | null;
  inlineButtons?: InlineButtonDTO[][] | null;
  botId?: string | null;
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
  customTag?: string | null;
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
  inviteCode?: string | null;
  onlyAdminsCanPost?: boolean;
  requireApproval?: boolean;
  pendingMembers?: PublicUser[];
  communityId?: string | null;
  topicName?: string | null;
  isSecretChat?: boolean;
  encryptionMode?: 'cloud' | 'e2ee';
  pinnedAt?: string | null;
  archived?: boolean;
  folder?: string | null;
  locked?: boolean;
  mutedUntil?: string | null;
  favorite?: boolean;
  notifyMode?: 'all' | 'highlights';
  mediaVisibility?: 'default' | 'yes' | 'no';
  disappearingTtlSec?: number | null;
}

export interface BroadcastListDTO {
  id: string;
  name: string;
  recipientIds: string[];
  recipients: PublicUser[];
  createdAt: string;
  updatedAt: string;
}

export interface CallLinkDTO {
  id: string;
  code: string;
  title: string;
  kind: CallKind;
  scheduledFor: string | null;
  conversationId: string | null;
  createdBy: string;
  createdAt: string;
}

export interface StorageBreakdownDTO {
  totalBytes: number;
  totalFiles: number;
  conversations: Array<{
    conversationId: string;
    name: string;
    bytes: number;
    count: number;
  }>;
}

export interface GlobalSearchResultDTO {
  message: MessageDTO;
  conversationTitle: string;
  conversationType: ConversationType;
}

export type StoryKind = 'text' | 'image' | 'video' | 'audio';
export type StoryPrivacy =
  | 'everyone'
  | 'contacts'
  | 'contacts_except'
  | 'only_share_with'
  | 'close_friends';

export interface StoryDTO {
  id: string;
  author: PublicUser;
  channelId?: string | null;
  kind: StoryKind;
  text: string;
  backgroundGradient: string;
  mediaUrl?: string | null;
  mediaMime?: string | null;
  stickerOverlay?: string | null;
  musicLabel?: string | null;
  privacy: StoryPrivacy;
  mentionedUserIds?: string[];
  albumName?: string | null;
  viewCount: number;
  viewedByMe: boolean;
  reactions: ReactionGroupDTO[];
  publishAt: string;
  expiresAt: string;
  createdAt: string;
}

export interface StoryGroupDTO {
  author: PublicUser;
  stories: StoryDTO[];
  hasUnviewed: boolean;
  muted?: boolean;
}

export interface StoryViewerDTO {
  user: PublicUser;
  viewedAt: string;
}

export interface ChannelDTO {
  id: string;
  handle: string;
  title: string;
  description: string;
  category?: 'general' | 'news' | 'tech' | 'sports' | 'entertainment' | 'education' | 'lifestyle';
  avatarUrl: string | null;
  isPublic: boolean;
  ownerId: string;
  adminIds: string[];
  followerCount: number;
  isFollowing: boolean;
  isAdmin: boolean;
  allowComments: boolean;
  postsCount: number;
  liveRoomCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelPostDTO {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  text: string;
  mediaUrl?: string | null;
  mediaMime?: string | null;
  mediaName?: string | null;
  poll?: PollDTO | null;
  viewCount: number;
  commentCount: number;
  reactions: ReactionGroupDTO[];
  publishAt: string;
  createdAt: string;
}

export interface ChannelCommentDTO {
  id: string;
  postId: string;
  author: PublicUser;
  text: string;
  createdAt: string;
}

export interface ChannelAnalyticsDTO {
  followerCount: number;
  postsCount: number;
  totalViews: number;
  avgViewsPerPost: number;
  totalReactions: number;
  totalComments: number;
}

export interface CommunityTopicDTO {
  conversationId: string;
  name: string;
  description: string | null;
  isAnnouncement: boolean;
}

export interface CommunityDTO {
  id: string;
  name: string;
  description: string;
  inviteCode: string | null;
  isPublic: boolean;
  ownerId: string;
  adminIds: string[];
  memberCount: number;
  isMember: boolean;
  isAdmin: boolean;
  requireApproval: boolean;
  pendingCount: number;
  pendingMembers?: PublicUser[];
  announcementConversationId: string;
  topics: CommunityTopicDTO[];
  createdAt: string;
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
  isLounge?: boolean;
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
  typing: (payload: {
    conversationId: string;
    userId: string;
    isTyping: boolean;
    mode?: 'typing' | 'recording';
  }) => void;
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
  'call:dismiss': (payload: {
    callId: string;
    conversationId: string;
    reason: 'answered' | 'declined';
  }) => void;
  'conversation:call-active': (payload: {
    conversationId: string;
    call: ActiveCallDTO | null;
  }) => void;
  'reminder:due': (payload: MessageReminderDTO) => void;
  'safety:scam-alert': (payload: ScamAlertEventDTO) => void;
}

export interface MergeAccountResultDTO {
  user: PublicUser;
  mergedConversations: number;
  mergedMessages: number;
}
