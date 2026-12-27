import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IRefreshToken {
  userId: Types.ObjectId;
  hash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RefreshTokenModel = Model<IRefreshToken>;
export type RefreshTokenDocument = HydratedDocument<IRefreshToken>;

const refreshTokenSchema = new Schema<IRefreshToken, RefreshTokenModel>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    hash: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken: RefreshTokenModel =
  (mongoose.models.RefreshToken as RefreshTokenModel | undefined) ??
  mongoose.model<IRefreshToken, RefreshTokenModel>('RefreshToken', refreshTokenSchema);
