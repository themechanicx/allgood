import type { ReportDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IReport {
  reporterId: Types.ObjectId;
  targetType: 'user' | 'message' | 'conversation' | 'story' | 'channel';
  targetId: string;
  reason: 'spam' | 'harassment' | 'inappropriate' | 'scam' | 'other';
  details: string;
  status: 'open' | 'reviewed';
  createdAt: Date;
  updatedAt: Date;
}

export interface IReportMethods {
  toDTO(): ReportDTO;
}

export type ReportModel = Model<IReport, object, IReportMethods>;
export type ReportDocument = HydratedDocument<IReport, IReportMethods>;

const reportSchema = new Schema<IReport, ReportModel, IReportMethods>(
  {
    reporterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: ['user', 'message', 'conversation', 'story', 'channel'],
      required: true,
    },
    targetId: {
      type: String,
      required: true,
      trim: true,
    },
    reason: {
      type: String,
      enum: ['spam', 'harassment', 'inappropriate', 'scam', 'other'],
      required: true,
    },
    details: {
      type: String,
      default: '',
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ['open', 'reviewed'],
      default: 'open',
    },
  },
  { timestamps: true },
);

reportSchema.method('toDTO', function toDTO(this: ReportDocument): ReportDTO {
  return {
    id: this._id.toString(),
    targetType: this.targetType,
    targetId: this.targetId,
    reason: this.reason,
    details: this.details,
    status: this.status,
    createdAt: this.createdAt.toISOString(),
  };
});

export const Report: ReportModel =
  (mongoose.models.Report as ReportModel | undefined) ??
  mongoose.model<IReport, ReportModel>('Report', reportSchema);
