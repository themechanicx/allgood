import type {
  AppointmentDTO,
  BusinessProfileDTO,
  CatalogItemDTO,
  CustomerLabelDTO,
  QuickReplyDTO,
} from '@chat/shared';
import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface IBusinessProfile {
  userId: Types.ObjectId;
  enabled: boolean;
  businessName: string;
  category: string;
  description: string;
  website: string;
  hours: string;
  greetingMessage: string;
  awayMessage: string;
  awayMode: boolean;
  quickReplies: QuickReplyDTO[];
  labels: CustomerLabelDTO[];
  conversationLabels: Record<string, string[]>;
  catalog: CatalogItemDTO[];
  appointments: AppointmentDTO[];
  inquiriesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IBusinessProfileMethods {
  toDTO(): BusinessProfileDTO;
}

export type BusinessProfileModel = Model<IBusinessProfile, object, IBusinessProfileMethods>;
export type BusinessProfileDocument = HydratedDocument<IBusinessProfile, IBusinessProfileMethods>;

const businessProfileSchema = new Schema<IBusinessProfile, BusinessProfileModel, IBusinessProfileMethods>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    enabled: { type: Boolean, default: false },
    businessName: { type: String, default: '' },
    category: { type: String, default: '' },
    description: { type: String, default: '' },
    website: { type: String, default: '' },
    hours: { type: String, default: '' },
    greetingMessage: { type: String, default: '' },
    awayMessage: { type: String, default: '' },
    awayMode: { type: Boolean, default: false },
    quickReplies: { type: Schema.Types.Mixed, default: [] },
    labels: { type: Schema.Types.Mixed, default: [] },
    conversationLabels: { type: Schema.Types.Mixed, default: {} },
    catalog: { type: Schema.Types.Mixed, default: [] },
    appointments: { type: Schema.Types.Mixed, default: [] },
    inquiriesCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

businessProfileSchema.method('toDTO', function toDTO(this: BusinessProfileDocument): BusinessProfileDTO {
  return {
    userId: this.userId.toString(),
    enabled: Boolean(this.enabled),
    businessName: this.businessName,
    category: this.category,
    description: this.description,
    website: this.website,
    hours: this.hours,
    greetingMessage: this.greetingMessage,
    awayMessage: this.awayMessage,
    awayMode: Boolean(this.awayMode),
    quickReplies: (this.quickReplies ?? []) as QuickReplyDTO[],
    labels: (this.labels ?? []) as CustomerLabelDTO[],
    conversationLabels: (this.conversationLabels ?? {}) as Record<string, string[]>,
    catalog: (this.catalog ?? []) as CatalogItemDTO[],
    appointments: (this.appointments ?? []) as AppointmentDTO[],
  };
});

export const BusinessProfile: BusinessProfileModel =
  (mongoose.models.BusinessProfile as BusinessProfileModel | undefined) ??
  mongoose.model<IBusinessProfile, BusinessProfileModel>('BusinessProfile', businessProfileSchema);
