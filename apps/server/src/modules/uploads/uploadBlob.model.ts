import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export interface IUploadBlob {
  key: string;
  mime: string;
  size: number;
  data: Buffer;
  ownerId: string;
  fileName: string;
  createdAt: Date;
}

export type UploadBlobModel = Model<IUploadBlob>;
export type UploadBlobDocument = HydratedDocument<IUploadBlob>;

const uploadBlobSchema = new Schema<IUploadBlob, UploadBlobModel>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
    },
    mime: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
    data: {
      type: Buffer,
      required: true,
    },
    ownerId: {
      type: String,
      required: true,
      index: true,
    },
    fileName: {
      type: String,
      required: true,
      default: 'file',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

export const UploadBlob: UploadBlobModel =
  (mongoose.models.UploadBlob as UploadBlobModel | undefined) ??
  mongoose.model<IUploadBlob, UploadBlobModel>('UploadBlob', uploadBlobSchema);
