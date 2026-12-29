import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IChannel {
  handle: string;
  title: string;
  description: string;
  category: 'general' | 'news' | 'tech' | 'sports' | 'entertainment' | 'education' | 'lifestyle';
  avatarKey?: string | null;
  isPublic: boolean;
  ownerId: Types.ObjectId;
  adminIds: Types.ObjectId[];
  followerIds: Types.ObjectId[];
  allowComments: boolean;
  postsCount: number;
  liveRoomCode?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ChannelModel = Model<IChannel>;
export type ChannelDocument = HydratedDocument<IChannel>;

const channelSchema = new Schema<IChannel, ChannelModel>(
  {
    handle: { type: String, required: true, unique: true, lowercase: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', trim: true, maxlength: 300 },
    category: {
      type: String,
      enum: ['general', 'news', 'tech', 'sports', 'entertainment', 'education', 'lifestyle'],
      default: 'general',
      index: true,
    },
    avatarKey: { type: String, default: null },
    isPublic: { type: Boolean, default: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    adminIds: { type: [Schema.Types.ObjectId], default: [] },
    followerIds: { type: [Schema.Types.ObjectId], default: [] },
    allowComments: { type: Boolean, default: true },
    postsCount: { type: Number, default: 0 },
    liveRoomCode: { type: String, default: null },
  },
  { timestamps: true },
);

export const Channel: ChannelModel =
  (mongoose.models.Channel as ChannelModel | undefined) ??
  mongoose.model<IChannel, ChannelModel>('Channel', channelSchema);
