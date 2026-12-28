import type { PrivacySettingsDTO, PublicUser } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  createdAt: Date;
}

export interface IFcmToken {
  token: string;
  platform: 'android' | 'ios';
  updatedAt: Date;
}

export interface IUser {
  email: string;
  phone?: string;
  googleId?: string;
  websiteLink?: string;
  passwordHash: string;
  name: string;
  username?: string;
  avatarKey?: string;
  bio?: string;
  privacy: PrivacySettingsDTO;
  blockedUserIds: Types.ObjectId[];
  contactUserIds: Types.ObjectId[];
  closeFriendIds: Types.ObjectId[];
  chatFolders: string[];
  lastSeen?: Date;
  isDemo: boolean;
  isBot: boolean;
  isGuest: boolean;
  demoPairId?: string;
  expiresAt?: Date;
  pushSubscriptions: IPushSubscription[];
  fcmTokens: IFcmToken[];
  starredMessageIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserMethods {
  toPublic(avatarUrl?: string | null): PublicUser;
}

export type UserModel = Model<IUser, object, IUserMethods>;
export type UserDocument = HydratedDocument<IUser, IUserMethods>;

const pushSubscriptionSchema = new Schema<IPushSubscription>(
  {
    endpoint: { type: String, required: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const fcmTokenSchema = new Schema<IFcmToken>(
  {
    token: { type: String, required: true },
    platform: { type: String, enum: ['android', 'ios'], default: 'android' },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const userSchema = new Schema<IUser, UserModel, IUserMethods>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },
    googleId: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },
    websiteLink: {
      type: String,
      trim: true,
      maxlength: 240,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    username: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
    },
    avatarKey: {
      type: String,
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 160,
    },
    privacy: {
      type: new Schema<PrivacySettingsDTO>(
        {
          showLastSeen: {
            type: String,
            enum: ['everyone', 'contacts', 'nobody'],
            default: 'everyone',
          },
          sendReadReceipts: {
            type: Boolean,
            default: true,
          },
        },
        { _id: false },
      ),
      default: () => ({ showLastSeen: 'everyone', sendReadReceipts: true }),
    },
    blockedUserIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    contactUserIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    closeFriendIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    chatFolders: {
      type: [String],
      default: () => ['Work', 'Family', 'Personal'],
    },
    lastSeen: {
      type: Date,
    },
    isDemo: {
      type: Boolean,
      default: false,
      required: true,
    },
    isBot: {
      type: Boolean,
      default: false,
      required: true,
    },
    isGuest: {
      type: Boolean,
      default: false,
      required: true,
    },
    demoPairId: {
      type: String,
    },
    // Leave undefined for real users so MongoDB's TTL index never deletes them.
    expiresAt: {
      type: Date,
    },
    pushSubscriptions: {
      type: [pushSubscriptionSchema],
      default: [],
    },
    fcmTokens: {
      type: [fcmTokenSchema],
      default: [],
    },
    starredMessageIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

// Keep a 24h backup buffer so hourly runCleanup(now) deletes demo/room conversations, messages,
// refresh tokens, and uploaded storage objects before MongoDB's TTL index removes the user doc.
userSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

userSchema.method(
  'toPublic',
  function toPublic(this: UserDocument, avatarUrl: string | null = null): PublicUser {
    const publicEmail = this.email.endsWith('@phone.relay.local') ? '' : this.email;
    return {
      id: this._id.toString(),
      name: this.name,
      email: publicEmail,
      ...(this.phone ? { phone: this.phone } : {}),
      ...(this.websiteLink ? { websiteLink: this.websiteLink } : {}),
      ...(this.username ? { username: this.username } : {}),
      avatarUrl,
      bio: this.bio ?? null,
      privacy: {
        showLastSeen: this.privacy?.showLastSeen ?? 'everyone',
        sendReadReceipts: this.privacy?.sendReadReceipts ?? true,
      },
      chatFolders:
        Array.isArray(this.chatFolders) && this.chatFolders.length > 0
          ? this.chatFolders
          : ['Work', 'Family', 'Personal'],
      lastSeen: this.lastSeen ? this.lastSeen.toISOString() : null,
      isDemo: this.isDemo,
      isBot: this.isBot,
      ...(this.isGuest ? { isGuest: true } : {}),
    };
  },
);

export const User: UserModel =
  (mongoose.models.User as UserModel | undefined) ??
  mongoose.model<IUser, UserModel>('User', userSchema);
