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

export interface IPasskey {
  credentialId: string;
  publicKeySpki: string;
  counter: number;
  label: string;
  createdAt: Date;
}

export interface IDpdpConsent {
  noticeVersion: string;
  consentedAt?: Date | null;
  ageConfirmed18Plus: boolean;
  optionalConsents: {
    aiAndTranslation: boolean;
    pushNotifications: boolean;
    scamShieldGuardian: boolean;
  };
  nomineeName?: string | null;
  nomineeContact?: string | null;
}

export interface IUser {
  email: string;
  phone?: string;
  googleId?: string;
  websiteLink?: string;
  passwordHash: string;
  twoStepPinHash?: string | null;
  passkeys: IPasskey[];
  name: string;
  username?: string;
  avatarKey?: string;
  bio?: string;
  privacy: PrivacySettingsDTO;
  blockedUserIds: Types.ObjectId[];
  contactUserIds: Types.ObjectId[];
  closeFriendIds: Types.ObjectId[];
  mutedStatusUserIds: Types.ObjectId[];
  guardianUserId?: Types.ObjectId | null;
  chatFolders: string[];
  lastSeen?: Date;
  lastActiveAt?: Date;
  dpdpConsent?: IDpdpConsent;
  isDemo: boolean;
  isBot: boolean;
  isGuest: boolean;
  demoPairId?: string;
  expiresAt?: Date;
  pushSubscriptions: IPushSubscription[];
  fcmTokens: IFcmToken[];
  nativePushEpoch: number;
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
    twoStepPinHash: {
      type: String,
      default: null,
    },
    passkeys: {
      type: [
        new Schema<IPasskey>(
          {
            credentialId: { type: String, required: true },
            publicKeySpki: { type: String, required: true },
            counter: { type: Number, default: 0 },
            label: { type: String, default: 'Passkey', maxlength: 60 },
            createdAt: { type: Date, default: () => new Date() },
          },
          { _id: false },
        ),
      ],
      default: [],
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
          profilePhoto: {
            type: String,
            enum: ['everyone', 'contacts', 'nobody'],
            default: 'everyone',
          },
          about: {
            type: String,
            enum: ['everyone', 'contacts', 'nobody'],
            default: 'everyone',
          },
          groupAdd: {
            type: String,
            enum: ['everyone', 'contacts', 'nobody'],
            default: 'everyone',
          },
          silenceUnknownCallers: { type: Boolean, default: false },
          relayCallsOnly: { type: Boolean, default: false },
          disableLinkPreviews: { type: Boolean, default: false },
          hideMessagePreview: { type: Boolean, default: false },
          defaultSecretChats: { type: Boolean, default: false },
          scamShieldEnabled: { type: Boolean, default: true },
          blockUnknownScreenShare: { type: Boolean, default: true },
        },
        { _id: false },
      ),
      default: () => ({
        showLastSeen: 'everyone',
        sendReadReceipts: true,
        profilePhoto: 'everyone',
        about: 'everyone',
        groupAdd: 'everyone',
        silenceUnknownCallers: false,
        relayCallsOnly: false,
        disableLinkPreviews: false,
        hideMessagePreview: false,
        defaultSecretChats: false,
        scamShieldEnabled: true,
        blockUnknownScreenShare: true,
      }),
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
    mutedStatusUserIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    guardianUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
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
    nativePushEpoch: {
      type: Number,
      default: 1,
    },
    lastActiveAt: {
      type: Date,
      default: () => new Date(),
      index: true,
    },
    dpdpConsent: {
      noticeVersion: { type: String, default: 'dpdp-2025-v1', maxlength: 32 },
      consentedAt: { type: Date, default: null },
      ageConfirmed18Plus: { type: Boolean, default: false },
      optionalConsents: {
        aiAndTranslation: { type: Boolean, default: true },
        pushNotifications: { type: Boolean, default: true },
        scamShieldGuardian: { type: Boolean, default: true },
      },
      nomineeName: { type: String, default: null, maxlength: 80 },
      nomineeContact: { type: String, default: null, maxlength: 160 },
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
        profilePhoto: this.privacy?.profilePhoto ?? 'everyone',
        about: this.privacy?.about ?? 'everyone',
        groupAdd: this.privacy?.groupAdd ?? 'everyone',
        silenceUnknownCallers: Boolean(this.privacy?.silenceUnknownCallers),
        relayCallsOnly: Boolean(this.privacy?.relayCallsOnly),
        disableLinkPreviews: Boolean(this.privacy?.disableLinkPreviews),
        hideMessagePreview: Boolean(this.privacy?.hideMessagePreview),
        defaultSecretChats: Boolean(this.privacy?.defaultSecretChats),
        scamShieldEnabled: this.privacy?.scamShieldEnabled ?? true,
        blockUnknownScreenShare: this.privacy?.blockUnknownScreenShare ?? true,
      },
      chatFolders:
        Array.isArray(this.chatFolders) && this.chatFolders.length > 0
          ? this.chatFolders
          : ['Work', 'Family', 'Personal'],
      lastSeen: this.lastSeen ? this.lastSeen.toISOString() : null,
      isDemo: this.isDemo,
      isBot: this.isBot,
      ...(this.isGuest ? { isGuest: true } : {}),
      hasTwoStepPin: Boolean(this.twoStepPinHash),
      passkeyCount: (this.passkeys ?? []).length,
      guardianUserId: this.guardianUserId ? this.guardianUserId.toString() : null,
    };
  },
);

export function sanitizePeerUser(pub: PublicUser): PublicUser {
  const {
    privacy: _privacy,
    chatFolders: _chatFolders,
    guardianUserId: _guardianUserId,
    guardianName: _guardianName,
    hasTwoStepPin: _hasTwoStepPin,
    passkeyCount: _passkeyCount,
    ...safe
  } = pub;
  void _privacy;
  void _chatFolders;
  void _guardianUserId;
  void _guardianName;
  void _hasTwoStepPin;
  void _passkeyCount;
  return safe;
}

export const User: UserModel =
  (mongoose.models.User as UserModel | undefined) ??
  mongoose.model<IUser, UserModel>('User', userSchema);
