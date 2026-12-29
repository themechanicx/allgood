import type { CallKind } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface ICallLink {
  code: string;
  title: string;
  kind: CallKind;
  scheduledFor?: Date | null;
  conversationId?: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type CallLinkModel = Model<ICallLink>;
export type CallLinkDocument = HydratedDocument<ICallLink>;

const callLinkSchema = new Schema<ICallLink, CallLinkModel>(
  {
    code: { type: String, required: true, unique: true, trim: true, lowercase: true },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: ['audio', 'video'], default: 'video' },
    scheduledFor: { type: Date, default: null },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true },
);

export const CallLink: CallLinkModel =
  (mongoose.models.CallLink as CallLinkModel | undefined) ??
  mongoose.model<ICallLink, CallLinkModel>('CallLink', callLinkSchema);
