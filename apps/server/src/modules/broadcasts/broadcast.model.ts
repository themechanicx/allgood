import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IBroadcastList {
  ownerId: Types.ObjectId;
  name: string;
  recipientIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export type BroadcastListModel = Model<IBroadcastList>;
export type BroadcastListDocument = HydratedDocument<IBroadcastList>;

const broadcastListSchema = new Schema<IBroadcastList, BroadcastListModel>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    recipientIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { timestamps: true },
);

export const BroadcastList: BroadcastListModel =
  (mongoose.models.BroadcastList as BroadcastListModel | undefined) ??
  mongoose.model<IBroadcastList, BroadcastListModel>('BroadcastList', broadcastListSchema);
