import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IChannelComment {
  channelId: Types.ObjectId;
  postId: Types.ObjectId;
  authorId: Types.ObjectId;
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ChannelCommentModel = Model<IChannelComment>;
export type ChannelCommentDocument = HydratedDocument<IChannelComment>;

const channelCommentSchema = new Schema<IChannelComment, ChannelCommentModel>(
  {
    channelId: { type: Schema.Types.ObjectId, ref: 'Channel', required: true, index: true },
    postId: { type: Schema.Types.ObjectId, ref: 'ChannelPost', required: true, index: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

export const ChannelComment: ChannelCommentModel =
  (mongoose.models.ChannelComment as ChannelCommentModel | undefined) ??
  mongoose.model<IChannelComment, ChannelCommentModel>('ChannelComment', channelCommentSchema);
