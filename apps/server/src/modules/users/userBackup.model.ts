import type { AutoBackupMode, BackupCountsDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IUserBackup {
  userId: Types.ObjectId;
  lastBackupAt: Date;
  autoBackup: AutoBackupMode;
  counts: BackupCountsDTO;
  sizeBytes: number;
  snapshotJson: string;
  createdAt: Date;
  updatedAt: Date;
}

export type UserBackupModel = Model<IUserBackup>;
export type UserBackupDocument = HydratedDocument<IUserBackup>;

const userBackupSchema = new Schema<IUserBackup, UserBackupModel>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    lastBackupAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    autoBackup: {
      type: String,
      enum: ['off', 'daily', 'weekly'],
      default: 'daily',
      required: true,
    },
    counts: {
      type: new Schema<BackupCountsDTO>(
        {
          conversations: { type: Number, required: true, default: 0 },
          messages: { type: Number, required: true, default: 0 },
          contacts: { type: Number, required: true, default: 0 },
          pendingInvites: { type: Number, required: true, default: 0 },
          starredMessages: { type: Number, required: true, default: 0 },
        },
        { _id: false },
      ),
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      default: 0,
    },
    snapshotJson: {
      type: String,
      required: true,
      default: '{}',
    },
  },
  { timestamps: true },
);

export const UserBackup: UserBackupModel =
  (mongoose.models.UserBackup as UserBackupModel | undefined) ??
  mongoose.model<IUserBackup, UserBackupModel>('UserBackup', userBackupSchema);
