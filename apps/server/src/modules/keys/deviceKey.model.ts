import type { DeviceKeyDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IDeviceKey {
  userId: Types.ObjectId;
  deviceId: string;
  deviceLabel: string;
  publicKeyJwk: {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
  };
  fingerprint: string;
  revokedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IDeviceKeyMethods {
  toDTO(): DeviceKeyDTO;
}

export type DeviceKeyModel = Model<IDeviceKey, object, IDeviceKeyMethods>;
export type DeviceKeyDocument = HydratedDocument<IDeviceKey, IDeviceKeyMethods>;

const deviceKeySchema = new Schema<IDeviceKey, DeviceKeyModel, IDeviceKeyMethods>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    deviceId: { type: String, required: true, trim: true, maxlength: 120 },
    deviceLabel: { type: String, default: 'Browser', trim: true, maxlength: 80 },
    publicKeyJwk: {
      type: new Schema(
        {
          kty: { type: String, enum: ['EC'], required: true },
          crv: { type: String, enum: ['P-256'], required: true },
          x: { type: String, required: true },
          y: { type: String, required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    fingerprint: { type: String, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

deviceKeySchema.index({ userId: 1, deviceId: 1 }, { unique: true });

deviceKeySchema.method('toDTO', function toDTO(this: DeviceKeyDocument): DeviceKeyDTO {
  return {
    id: this._id.toString(),
    userId: this.userId.toString(),
    deviceId: this.deviceId,
    deviceLabel: this.deviceLabel,
    publicKeyJwk: {
      kty: this.publicKeyJwk.kty,
      crv: this.publicKeyJwk.crv,
      x: this.publicKeyJwk.x,
      y: this.publicKeyJwk.y,
    },
    fingerprint: this.fingerprint,
    revokedAt: this.revokedAt ? this.revokedAt.toISOString() : null,
    createdAt: this.createdAt.toISOString(),
  };
});

export const DeviceKey: DeviceKeyModel =
  (mongoose.models.DeviceKey as DeviceKeyModel | undefined) ??
  mongoose.model<IDeviceKey, DeviceKeyModel>('DeviceKey', deviceKeySchema);
