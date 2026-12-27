import type { ConversationMemberRole, ConversationType, MessageType } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IConversationMember {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  role: ConversationMemberRole;
  lastReadMessageId?: Types.ObjectId | null;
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
}

export interface IConversation {
  type: ConversationType;
  members: IConversationMember[];
  name?: string;
  avatarKey?: string;
  lastMessage?: ILastMessage | null;
  directKey?: string;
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
      enum: ['text', 'system'],
      required: true,
    },
    text: {
      type: String,
      required: true,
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
    // Set ONLY for direct conversations (`[idA, idB].sort().join(':')`).
    // Leaving this omitted/undefined on groups ensures MongoDB's sparse unique index ignores them.
    directKey: {
      type: String,
      unique: true,
      sparse: true,
    },
  },
  {
    timestamps: true,
  },
);

conversationSchema.index({ 'members.userId': 1, updatedAt: -1 });

export const Conversation: ConversationModel =
  (mongoose.models.Conversation as ConversationModel | undefined) ??
  mongoose.model<IConversation, ConversationModel>('Conversation', conversationSchema);
