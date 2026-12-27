import type { ScheduledMessageDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IScheduledMessage {
  conversationId: Types.ObjectId;
  senderId: Types.ObjectId;
  text: string;
  silent: boolean;
  scheduledFor: Date;
  status: 'pending' | 'sent' | 'cancelled';
  createdAt: Date;
  updatedAt: Date;
}

export interface IScheduledMessageMethods {
  toDTO(): ScheduledMessageDTO;
}

export type ScheduledMessageModel = Model<IScheduledMessage, object, IScheduledMessageMethods>;
export type ScheduledMessageDocument = HydratedDocument<
  IScheduledMessage,
  IScheduledMessageMethods
>;

const scheduledMessageSchema = new Schema<
  IScheduledMessage,
  ScheduledMessageModel,
  IScheduledMessageMethods
>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
    },
    silent: {
      type: Boolean,
      default: false,
    },
    scheduledFor: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'sent', 'cancelled'],
      default: 'pending',
      required: true,
    },
  },
  { timestamps: true },
);

scheduledMessageSchema.index({ status: 1, scheduledFor: 1 });
scheduledMessageSchema.index({ conversationId: 1, senderId: 1, status: 1 });

scheduledMessageSchema.method('toDTO', function toDTO(this: ScheduledMessageDocument): ScheduledMessageDTO {
  return {
    id: this._id.toString(),
    conversationId: this.conversationId.toString(),
    senderId: this.senderId.toString(),
    text: this.text,
    silent: Boolean(this.silent),
    scheduledFor: this.scheduledFor.toISOString(),
    status: this.status,
    createdAt: this.createdAt.toISOString(),
  };
});

export const ScheduledMessage: ScheduledMessageModel =
  (mongoose.models.ScheduledMessage as ScheduledMessageModel | undefined) ??
  mongoose.model<IScheduledMessage, ScheduledMessageModel>(
    'ScheduledMessage',
    scheduledMessageSchema,
  );
