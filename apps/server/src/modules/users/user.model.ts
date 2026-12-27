import type { PublicUser } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export interface IUser {
  email: string;
  passwordHash: string;
  name: string;
  avatarKey?: string;
  lastSeen?: Date;
  isDemo: boolean;
  isBot: boolean;
  demoPairId?: string;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserMethods {
  toPublic(): PublicUser;
}

export type UserModel = Model<IUser, object, IUserMethods>;
export type UserDocument = HydratedDocument<IUser, IUserMethods>;

const userSchema = new Schema<IUser, UserModel, IUserMethods>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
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
    avatarKey: {
      type: String,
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
    demoPairId: {
      type: String,
    },
    // Leave undefined for real users so MongoDB's TTL index never deletes them.
    expiresAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  },
);

// Keep a 24h backup buffer so hourly runCleanup(now) deletes demo conversations, messages,
// refresh tokens (and Phase 2 R2 objects) before MongoDB's TTL index removes the user doc.
userSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

userSchema.method('toPublic', function toPublic(this: UserDocument): PublicUser {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    avatarUrl: null,
    lastSeen: this.lastSeen ? this.lastSeen.toISOString() : null,
    isDemo: this.isDemo,
    isBot: this.isBot,
  };
});

export const User: UserModel =
  (mongoose.models.User as UserModel | undefined) ??
  mongoose.model<IUser, UserModel>('User', userSchema);
