import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface ICommunityTopic {
  conversationId: Types.ObjectId;
  name: string;
  description?: string | null;
  isAnnouncement: boolean;
}

export interface ICommunity {
  name: string;
  description: string;
  inviteCode: string;
  isPublic: boolean;
  ownerId: Types.ObjectId;
  adminIds: Types.ObjectId[];
  memberIds: Types.ObjectId[];
  requireApproval: boolean;
  pendingMemberIds: Types.ObjectId[];
  announcementConversationId: Types.ObjectId;
  topics: ICommunityTopic[];
  createdAt: Date;
  updatedAt: Date;
}

export type CommunityModel = Model<ICommunity>;
export type CommunityDocument = HydratedDocument<ICommunity>;

const communitySchema = new Schema<ICommunity, CommunityModel>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', trim: true, maxlength: 300 },
    inviteCode: { type: String, required: true, unique: true },
    isPublic: { type: Boolean, default: false },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    adminIds: { type: [Schema.Types.ObjectId], default: [] },
    memberIds: { type: [Schema.Types.ObjectId], default: [] },
    requireApproval: { type: Boolean, default: false },
    pendingMemberIds: { type: [Schema.Types.ObjectId], default: [] },
    announcementConversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    topics: {
      type: [
        new Schema<ICommunityTopic>(
          {
            conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
            name: { type: String, required: true, trim: true, maxlength: 40 },
            description: { type: String, default: null },
            isAnnouncement: { type: Boolean, default: false },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

export const Community: CommunityModel =
  (mongoose.models.Community as CommunityModel | undefined) ??
  mongoose.model<ICommunity, CommunityModel>('Community', communitySchema);
