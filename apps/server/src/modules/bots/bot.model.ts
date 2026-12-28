import type { BotCommandDTO, BotDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IBot {
  botUserId: Types.ObjectId;
  ownerId: Types.ObjectId;
  name: string;
  username: string;
  description: string;
  tokenHash: string;
  webhookSecret: string;
  webhookUrl?: string | null;
  commands: BotCommandDTO[];
  permissions: string[];
  isPublic: boolean;
  isSuspended: boolean;
  messagesSent: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IBotMethods {
  toDTO(): BotDTO;
}

export type BotModel = Model<IBot, object, IBotMethods>;
export type BotDocument = HydratedDocument<IBot, IBotMethods>;

const botSchema = new Schema<IBot, BotModel, IBotMethods>(
  {
    botUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '', maxlength: 240 },
    tokenHash: { type: String, required: true, unique: true },
    webhookSecret: { type: String, required: true },
    webhookUrl: { type: String, default: null },
    commands: {
      type: [
        new Schema<BotCommandDTO>(
          {
            command: { type: String, required: true },
            description: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    permissions: { type: [String], default: ['send_messages', 'read_commands'] },
    isPublic: { type: Boolean, default: true },
    isSuspended: { type: Boolean, default: false },
    messagesSent: { type: Number, default: 0 },
  },
  { timestamps: true },
);

botSchema.method('toDTO', function toDTO(this: BotDocument): BotDTO {
  return {
    id: this._id.toString(),
    botUserId: this.botUserId.toString(),
    ownerId: this.ownerId.toString(),
    name: this.name,
    username: this.username,
    description: this.description,
    webhookUrl: this.webhookUrl ?? null,
    commands: (this.commands ?? []).map((c) => ({ command: c.command, description: c.description })),
    permissions: [...(this.permissions ?? [])],
    isPublic: Boolean(this.isPublic),
    isSuspended: Boolean(this.isSuspended),
    messagesSent: this.messagesSent ?? 0,
    createdAt: this.createdAt.toISOString(),
  };
});

export const Bot: BotModel =
  (mongoose.models.Bot as BotModel | undefined) ??
  mongoose.model<IBot, BotModel>('Bot', botSchema);
