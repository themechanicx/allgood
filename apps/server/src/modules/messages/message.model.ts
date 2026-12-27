import type { MessageDTO, MessageType } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IMessage {
  conversationId: Types.ObjectId;
  senderId: Types.ObjectId | null;
  type: MessageType;
  text: string;
  clientId: string;
  deliveredTo: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export interface IMessageMethods {
  toDTO(): MessageDTO;
}

export type MessageModel = Model<IMessage, object, IMessageMethods>;
export type MessageDocument = HydratedDocument<IMessage, IMessageMethods>;

const messageSchema = new Schema<IMessage, MessageModel, IMessageMethods>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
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
    deliveredTo: {
      type: [Schema.Types.ObjectId],
      default: [],
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

messageSchema.index({ senderId: 1, clientId: 1 }, { unique: true });
messageSchema.index({ conversationId: 1, _id: -1 });

messageSchema.method('toDTO', function toDTO(this: MessageDocument): MessageDTO {
  return {
    id: this._id.toString(),
    conversationId: this.conversationId.toString(),
    senderId: this.senderId ? this.senderId.toString() : null,
    type: this.type,
    text: this.text,
    clientId: this.clientId,
    createdAt: this.createdAt.toISOString(),
    deliveredTo: this.deliveredTo.map((id) => id.toString()),
  };
});

export const Message: MessageModel =
  (mongoose.models.Message as MessageModel | undefined) ??
  mongoose.model<IMessage, MessageModel>('Message', messageSchema);
