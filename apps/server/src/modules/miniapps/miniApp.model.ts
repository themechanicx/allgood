import type { MiniAppDTO } from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IMiniApp {
  slug: string;
  ownerId?: Types.ObjectId | null;
  name: string;
  description: string;
  url: string;
  permissions: string[];
  isBuiltIn: boolean;
  launchesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMiniAppMethods {
  toDTO(): MiniAppDTO;
}

export type MiniAppModel = Model<IMiniApp, object, IMiniAppMethods>;
export type MiniAppDocument = HydratedDocument<IMiniApp, IMiniAppMethods>;

const miniAppSchema = new Schema<IMiniApp, MiniAppModel, IMiniAppMethods>(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    description: { type: String, default: '', maxlength: 200 },
    url: { type: String, required: true, trim: true, maxlength: 512 },
    permissions: { type: [String], default: ['theme'] },
    isBuiltIn: { type: Boolean, default: false },
    launchesCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

miniAppSchema.method('toDTO', function toDTO(this: MiniAppDocument): MiniAppDTO {
  return {
    id: this._id.toString(),
    slug: this.slug,
    ownerId: this.ownerId ? this.ownerId.toString() : null,
    name: this.name,
    description: this.description,
    url: this.url,
    permissions: [...(this.permissions ?? [])],
    isBuiltIn: Boolean(this.isBuiltIn),
    launchesCount: this.launchesCount ?? 0,
    createdAt: this.createdAt.toISOString(),
  };
});

export const MiniApp: MiniAppModel =
  (mongoose.models.MiniApp as MiniAppModel | undefined) ??
  mongoose.model<IMiniApp, MiniAppModel>('MiniApp', miniAppSchema);
