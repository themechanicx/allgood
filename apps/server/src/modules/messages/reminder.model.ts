import type { MessageReminderDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IMessageReminder {
  userId: Types.ObjectId;
  conversationId: Types.ObjectId;
  messageId: Types.ObjectId;
  messagePreview: string;
  note: string;
  remindAt: Date;
  status: 'pending' | 'sent' | 'cancelled';
  createdAt: Date;
  updatedAt: Date;
}

export interface IMessageReminderMethods {
  toDTO(): MessageReminderDTO;
}

export type MessageReminderModel = Model<IMessageReminder, object, IMessageReminderMethods>;
export type MessageReminderDocument = HydratedDocument<IMessageReminder, IMessageReminderMethods>;

const messageReminderSchema = new Schema<IMessageReminder, MessageReminderModel, IMessageReminderMethods>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    messageId: { type: Schema.Types.ObjectId, ref: 'Message', required: true },
    messagePreview: { type: String, default: '', maxlength: 140 },
    note: { type: String, default: '', maxlength: 160 },
    remindAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['pending', 'sent', 'cancelled'],
      default: 'pending',
      required: true,
    },
  },
  { timestamps: true },
);

messageReminderSchema.index({ status: 1, remindAt: 1 });
messageReminderSchema.index({ userId: 1, status: 1, remindAt: 1 });

messageReminderSchema.method('toDTO', function toDTO(this: MessageReminderDocument): MessageReminderDTO {
  return {
    id: this._id.toString(),
    conversationId: this.conversationId.toString(),
    messageId: this.messageId.toString(),
    messagePreview: this.messagePreview,
    note: this.note,
    remindAt: this.remindAt.toISOString(),
    status: this.status,
    createdAt: this.createdAt.toISOString(),
  };
});

export const MessageReminder: MessageReminderModel =
  (mongoose.models.MessageReminder as MessageReminderModel | undefined) ??
  mongoose.model<IMessageReminder, MessageReminderModel>('MessageReminder', messageReminderSchema);
