import type { AuditLogDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export interface IAuditLog {
  userId: Types.ObjectId;
  action: string;
  meta: Record<string, string | number | boolean | null>;
  retentionClass: 'security_1y' | 'traffic_1y';
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IAuditLogMethods {
  toDTO(): AuditLogDTO;
}

export type AuditLogModel = Model<IAuditLog, object, IAuditLogMethods>;
export type AuditLogDocument = HydratedDocument<IAuditLog, IAuditLogMethods>;

const auditLogSchema = new Schema<IAuditLog, AuditLogModel, IAuditLogMethods>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    meta: { type: Schema.Types.Mixed, default: {} },
    retentionClass: {
      type: String,
      enum: ['security_1y', 'traffic_1y'],
      default: 'security_1y',
    },
    // India DPDP Rules 6(1)(e) & 8(3): retain security/processing logs for 1 year, then auto-purge.
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + ONE_YEAR_MS),
    },
  },
  { timestamps: true },
);

auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

auditLogSchema.method('toDTO', function toDTO(this: AuditLogDocument): AuditLogDTO {
  return {
    id: this._id.toString(),
    action: this.action,
    meta: (this.meta ?? {}) as Record<string, string | number | boolean | null>,
    createdAt: this.createdAt.toISOString(),
  };
});

export const AuditLog: AuditLogModel =
  (mongoose.models.AuditLog as AuditLogModel | undefined) ??
  mongoose.model<IAuditLog, AuditLogModel>('AuditLog', auditLogSchema);

export async function recordAuditLog(
  userId: Types.ObjectId | string,
  action: string,
  meta: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  await AuditLog.create({ userId, action, meta }).catch(() => undefined);
}
