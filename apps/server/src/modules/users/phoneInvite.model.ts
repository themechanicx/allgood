import type { PhoneInviteDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IPhoneInvite {
  inviterId: Types.ObjectId;
  phone: string;
  displayName?: string | null;
  status: 'pending' | 'accepted';
  acceptedUserId?: Types.ObjectId | null;
  acceptedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPhoneInviteMethods {
  toDTO(webOrigin: string): PhoneInviteDTO;
}

export type PhoneInviteModel = Model<IPhoneInvite, object, IPhoneInviteMethods>;
export type PhoneInviteDocument = HydratedDocument<IPhoneInvite, IPhoneInviteMethods>;

const phoneInviteSchema = new Schema<IPhoneInvite, PhoneInviteModel, IPhoneInviteMethods>(
  {
    inviterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 60,
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted'],
      default: 'pending',
      required: true,
    },
    acceptedUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

phoneInviteSchema.index({ inviterId: 1, phone: 1 }, { unique: true });

phoneInviteSchema.method(
  'toDTO',
  function toDTO(this: PhoneInviteDocument, webOrigin: string): PhoneInviteDTO {
    const base = webOrigin.replace(/\/$/, '');
    const inviteUrl = `${base}/signup?phone=${encodeURIComponent(this.phone)}&ref=${this.inviterId.toString()}`;
    return {
      id: this._id.toString(),
      phone: this.phone,
      displayName: this.displayName ?? null,
      inviteUrl,
      status: this.status,
      createdAt: this.createdAt.toISOString(),
    };
  },
);

export const PhoneInvite: PhoneInviteModel =
  (mongoose.models.PhoneInvite as PhoneInviteModel | undefined) ??
  mongoose.model<IPhoneInvite, PhoneInviteModel>('PhoneInvite', phoneInviteSchema);
