import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IBotUpdate {
  botId: Types.ObjectId;
  updateSeq: number;
  kind: 'message' | 'callback_query';
  payload: Record<string, unknown>;
  createdAt: Date;
}

export type BotUpdateModel = Model<IBotUpdate>;
export type BotUpdateDocument = HydratedDocument<IBotUpdate>;

const botUpdateSchema = new Schema<IBotUpdate, BotUpdateModel>(
  {
    botId: { type: Schema.Types.ObjectId, ref: 'Bot', required: true, index: true },
    updateSeq: { type: Number, required: true },
    kind: { type: String, enum: ['message', 'callback_query'], required: true },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);

botUpdateSchema.index({ botId: 1, updateSeq: 1 });

export const BotUpdate: BotUpdateModel =
  (mongoose.models.BotUpdate as BotUpdateModel | undefined) ??
  mongoose.model<IBotUpdate, BotUpdateModel>('BotUpdate', botUpdateSchema);
