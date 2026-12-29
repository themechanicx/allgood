import type { ConversationMemberRole, ConversationType, MessageType } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

const MESSAGE_TYPES: MessageType[] = [
  'text',
  'image',
  'video',
  'file',
  'audio',
  'poll',
  'checklist',
  'event',
  'location',
  'contact',
  'sticker',
  'call',
  'system',
];

export interface IConversationMember {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  role: ConversationMemberRole;
  lastReadMessageId?: Types.ObjectId | null;
  markedUnread?: boolean;
  pinnedAt?: Date | null;
  archived?: boolean;
  folder?: string | null;
  locked?: boolean;
  mutedUntil?: Date | null;
  favorite?: boolean;
  notifyMode?: 'all' | 'highlights';
  mediaVisibility?: 'default' | 'yes' | 'no';
  customTag?: string | null;
  clearedBefore?: Date | null;
  hiddenAt?: Date | null;
  joinedAt: Date;
}

export interface ILastMessage {
  id: Types.ObjectId;
  senderId: Types.ObjectId | null;
  type: MessageType;
  text: string;
  clientId: string;
  createdAt: Date;
  deliveredTo: Types.ObjectId[];
  attachmentName?: string | null;
  deletedAt?: Date | null;
  ephemeral?: {
    ttlSeconds: number;
    expiresAt?: Date | null;
  } | null;
  silent?: boolean;
}

export interface IConversation {
  type: ConversationType;
  members: IConversationMember[];
  name?: string;
  avatarKey?: string;
  lastMessage?: ILastMessage | null;
  directKey?: string;
  pinnedMessageId?: Types.ObjectId | null;
  isEphemeralRoom?: boolean;
  roomCode?: string;
  roomPasscodeHash?: string;
  expiresAt?: Date;
  messageSeq?: number;
  inviteCode?: string;
  onlyAdminsCanPost?: boolean;
  requireApproval?: boolean;
  pendingMemberIds?: Types.ObjectId[];
  communityId?: Types.ObjectId;
  topicName?: string;
  isSecretChat?: boolean;
  disappearingTtlSec?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ConversationModel = Model<IConversation>;
export type ConversationDocument = HydratedDocument<IConversation>;

const conversationMemberSchema = new Schema<IConversationMember>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  role: {
    type: String,
    enum: ['admin', 'member'],
    required: true,
  },
  lastReadMessageId: {
    type: Schema.Types.ObjectId,
    default: null,
  },
  markedUnread: {
    type: Boolean,
    default: false,
  },
  pinnedAt: {
    type: Date,
    default: null,
  },
  archived: {
    type: Boolean,
    default: false,
  },
  folder: {
    type: String,
    trim: true,
    default: null,
  },
  locked: {
    type: Boolean,
    default: false,
  },
  mutedUntil: {
    type: Date,
    default: null,
  },
  favorite: {
    type: Boolean,
    default: false,
  },
  notifyMode: {
    type: String,
    enum: ['all', 'highlights'],
    default: 'all',
  },
  mediaVisibility: {
    type: String,
    enum: ['default', 'yes', 'no'],
    default: 'default',
  },
  customTag: {
    type: String,
    trim: true,
    maxlength: 24,
    default: null,
  },
  clearedBefore: {
    type: Date,
    default: null,
  },
  hiddenAt: {
    type: Date,
    default: null,
  },
  joinedAt: {
    type: Date,
    required: true,
    default: () => new Date(),
  },
});

const lastMessageSchema = new Schema<ILastMessage>(
  {
    id: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    type: {
      type: String,
      enum: MESSAGE_TYPES,
      required: true,
    },
    text: {
      type: String,
      default: '',
    },
    clientId: {
      type: String,
      required: true,
    },
    createdAt: {
      type: Date,
      required: true,
    },
    deliveredTo: {
      type: [Schema.Types.ObjectId],
      default: [],
      required: true,
    },
    attachmentName: {
      type: String,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    ephemeral: {
      type: new Schema(
        {
          ttlSeconds: { type: Number, required: true },
          expiresAt: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    silent: {
      type: Boolean,
      default: false,
    },
  },
  { _id: false },
);

const conversationSchema = new Schema<IConversation, ConversationModel>(
  {
    type: {
      type: String,
      enum: ['direct', 'group'],
      required: true,
    },
    members: {
      type: [conversationMemberSchema],
      required: true,
    },
    name: {
      type: String,
      trim: true,
    },
    avatarKey: {
      type: String,
    },
    lastMessage: {
      type: lastMessageSchema,
      default: null,
    },
    directKey: {
      type: String,
      unique: true,
      sparse: true,
    },
    pinnedMessageId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    isEphemeralRoom: {
      type: Boolean,
      default: false,
    },
    roomCode: {
      type: String,
      unique: true,
      sparse: true,
    },
    roomPasscodeHash: {
      type: String,
    },
    expiresAt: {
      type: Date,
    },
    messageSeq: {
      type: Number,
      default: 0,
    },
    inviteCode: {
      type: String,
      unique: true,
      sparse: true,
    },
    onlyAdminsCanPost: {
      type: Boolean,
      default: false,
    },
    requireApproval: {
      type: Boolean,
      default: false,
    },
    pendingMemberIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    communityId: {
      type: Schema.Types.ObjectId,
      ref: 'Community',
      index: true,
    },
    topicName: {
      type: String,
      trim: true,
    },
    isSecretChat: {
      type: Boolean,
      default: false,
    },
    disappearingTtlSec: {
      type: Number,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

conversationSchema.index({ 'members.userId': 1, updatedAt: -1 });
conversationSchema.index({ isEphemeralRoom: 1, expiresAt: 1 }, { sparse: true });

export const Conversation: ConversationModel =
  (mongoose.models.Conversation as ConversationModel | undefined) ??
  mongoose.model<IConversation, ConversationModel>('Conversation', conversationSchema);
