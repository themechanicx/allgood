import type { DpdpRequestDTO, DpdpRequestType } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

const REQUEST_RETENTION_MS = 455 * 24 * 60 * 60 * 1000; // ~15 months

export interface IDpdpRequest {
  ticketId: string;
  userId: Types.ObjectId;
  type: DpdpRequestType;
  details: string;
  contactEmail?: string | null;
  status: 'submitted' | 'in_review' | 'resolved';
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IDpdpRequestMethods {
  toDTO(): DpdpRequestDTO;
}

export type DpdpRequestModel = Model<IDpdpRequest, object, IDpdpRequestMethods>;
export type DpdpRequestDocument = HydratedDocument<IDpdpRequest, IDpdpRequestMethods>;

const dpdpRequestSchema = new Schema<IDpdpRequest, DpdpRequestModel, IDpdpRequestMethods>(
  {
    ticketId: { type: String, required: true, unique: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: ['access', 'correction', 'erasure', 'withdraw_consent', 'nomination', 'grievance'],
      required: true,
    },
    details: { type: String, required: true, trim: true, maxlength: 1500 },
    contactEmail: { type: String, default: null, trim: true, lowercase: true, maxlength: 160 },
    status: {
      type: String,
      enum: ['submitted', 'in_review', 'resolved'],
      default: 'submitted',
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + REQUEST_RETENTION_MS),
    },
  },
  { timestamps: true },
);

dpdpRequestSchema.index({ userId: 1, createdAt: -1 });
dpdpRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

dpdpRequestSchema.method('toDTO', function toDTO(this: DpdpRequestDocument): DpdpRequestDTO {
  return {
    id: this._id.toString(),
    ticketId: this.ticketId,
    type: this.type,
    details: this.details,
    contactEmail: this.contactEmail ?? null,
    status: this.status,
    createdAt: this.createdAt.toISOString(),
  };
});

export const DpdpRequest: DpdpRequestModel =
  (mongoose.models.DpdpRequest as DpdpRequestModel | undefined) ??
  mongoose.model<IDpdpRequest, DpdpRequestModel>('DpdpRequest', dpdpRequestSchema);
