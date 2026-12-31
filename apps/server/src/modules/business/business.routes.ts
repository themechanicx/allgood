import crypto from 'node:crypto';
import {
  appointmentInputSchema,
  businessProfileUpdateSchema,
  catalogItemInputSchema,
  orderInquirySchema,
  type BusinessProfileUpdateInput,
  type CatalogItemDTO,
  type CatalogItemInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { parseObjectId, type MessageService } from '../messages/message.service.js';
import { areUsersBlocked } from '../safety/blocks.js';
import { User } from '../users/user.model.js';
import { BusinessProfile } from './business.model.js';

const labelAssignSchema = z.object({ labelIds: z.array(z.string().max(40)).max(12) });
const apptStatusSchema = z.object({ status: z.enum(['confirmed', 'cancelled']) });

export function createBusinessRouter({
  requireAuth,
  conversationService,
  messageService,
  emitter,
}: {
  requireAuth: RequestHandler;
  conversationService: ConversationService;
  messageService: MessageService;
  emitter: RealtimeEmitter;
}): Router {
  const router = Router();
  router.use(requireAuth);

  async function getOrCreate(userId: string) {
    const uid = parseObjectId(userId, 'user ID');
    let doc = await BusinessProfile.findOne({ userId: uid }).exec();
    if (!doc) {
      doc = await BusinessProfile.create({ userId: uid });
    }
    return doc;
  }

  router.get(
    '/me',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json((await getOrCreate(req.userId)).toDTO());
    }),
  );

  router.put(
    '/me',
    validate(businessProfileUpdateSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const doc = await getOrCreate(req.userId);
      const input = req.body as BusinessProfileUpdateInput;
      if (input.enabled !== undefined) doc.enabled = input.enabled;
      if (input.businessName !== undefined) doc.businessName = input.businessName;
      if (input.category !== undefined) doc.category = input.category;
      if (input.description !== undefined) doc.description = input.description;
      if (input.website !== undefined) doc.website = input.website;
      if (input.hours !== undefined) doc.hours = input.hours;
      if (input.greetingMessage !== undefined) doc.greetingMessage = input.greetingMessage;
      if (input.awayMessage !== undefined) doc.awayMessage = input.awayMessage;
      if (input.awayMode !== undefined) doc.awayMode = input.awayMode;
      if (input.quickReplies !== undefined) {
        doc.quickReplies = input.quickReplies;
        doc.markModified('quickReplies');
      }
      if (input.labels !== undefined) {
        doc.labels = input.labels;
        doc.markModified('labels');
      }
      await doc.save();
      res.status(200).json(doc.toDTO());
    }),
  );

  router.get(
    '/me/analytics',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const doc = await getOrCreate(req.userId);
      res.status(200).json({
        catalogCount: (doc.catalog ?? []).length,
        inquiriesCount: doc.inquiriesCount ?? 0,
        appointmentsCount: (doc.appointments ?? []).length,
        labeledChatsCount: Object.keys(doc.conversationLabels ?? {}).length,
      });
    }),
  );

  router.post(
    '/me/catalog',
    validate(catalogItemInputSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const doc = await getOrCreate(req.userId);
      const item: CatalogItemDTO = {
        id: `item_${crypto.randomBytes(4).toString('hex')}`,
        ...(req.body as CatalogItemInput),
      };
      doc.catalog = [...(doc.catalog ?? []), item];
      doc.markModified('catalog');
      await doc.save();
      res.status(201).json(item);
    }),
  );

  router.delete(
    '/me/catalog/:itemId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const doc = await getOrCreate(req.userId);
      doc.catalog = (doc.catalog ?? []).filter((i) => i.id !== req.params.itemId);
      doc.markModified('catalog');
      await doc.save();
      res.status(204).send();
    }),
  );

  router.put(
    '/me/labels/:conversationId',
    validate(labelAssignSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const convOid = parseObjectId(req.params.conversationId ?? '', 'conversation ID');
      const convId = convOid.toString();
      await conversationService.assertMember(convId, req.userId);
      const doc = await getOrCreate(req.userId);
      const next = { ...(doc.conversationLabels ?? {}) };
      next[convId] = (req.body as { labelIds: string[] }).labelIds;
      doc.conversationLabels = next;
      doc.markModified('conversationLabels');
      await doc.save();
      res.status(200).json(doc.toDTO());
    }),
  );

  router.patch(
    '/me/appointments/:id',
    validate(apptStatusSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const doc = await getOrCreate(req.userId);
      const appts = [...(doc.appointments ?? [])];
      const idx = appts.findIndex((a) => a.id === req.params.id);
      if (idx === -1) throw new HttpError(404, 'NOT_FOUND', 'Appointment not found');
      appts[idx] = { ...appts[idx]!, status: (req.body as { status: 'confirmed' | 'cancelled' }).status };
      doc.appointments = appts;
      doc.markModified('appointments');
      await doc.save();
      res.status(200).json(appts[idx]);
    }),
  );

  router.get(
    '/:userId',
    asyncHandler(async (req, res) => {
      const uid = parseObjectId(req.params.userId ?? '', 'user ID');
      const doc = await BusinessProfile.findOne({ userId: uid, enabled: true }).exec();
      if (!doc) {
        res.status(200).json(null);
        return;
      }
      const dto = doc.toDTO();
      // Only expose public storefront fields to visitors
      res.status(200).json({
        userId: dto.userId,
        enabled: dto.enabled,
        businessName: dto.businessName,
        category: dto.category,
        description: dto.description,
        website: dto.website,
        hours: dto.hours,
        awayMode: dto.awayMode,
        catalog: dto.catalog,
        quickReplies: [],
        labels: [],
        conversationLabels: {},
        greetingMessage: '',
        awayMessage: '',
        appointments: [],
      });
    }),
  );

  router.post(
    '/:userId/inquiries',
    validate(orderInquirySchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const bizUid = parseObjectId(req.params.userId ?? '', 'business user ID').toString();
      if (await areUsersBlocked(req.userId, bizUid)) {
        throw new HttpError(403, 'BLOCKED', 'Cannot message this business while blocked');
      }
      const doc = await BusinessProfile.findOne({ userId: bizUid, enabled: true }).exec();
      if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Business profile not found');
      const body = req.body as z.infer<typeof orderInquirySchema>;
      const lines: string[] = [];
      let total = 0;
      let currency = 'INR';
      for (const reqItem of body.items) {
        const cat = (doc.catalog ?? []).find((c) => c.id === reqItem.itemId);
        if (!cat) continue;
        currency = cat.currency;
        const sub = cat.price * reqItem.qty;
        total += sub;
        lines.push(`• ${cat.title} × ${reqItem.qty} = ${currency} ${sub.toFixed(2)}`);
      }
      if (lines.length === 0) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'No valid catalog items selected');
      }
      const summary = [
        `Order Inquiry — ${doc.businessName || 'Store'}`,
        ...lines,
        `Total: ${currency} ${total.toFixed(2)}`,
        ...(body.note ? [`Note: ${body.note}`] : []),
        '(Payment handled offline / via compliant merchant gateway — not charged inside allgood?)',
      ].join('\n');
      const { conversation } = await conversationService.createDirect(req.userId, bizUid);
      const { message } = await messageService.create({
        conversationId: conversation.id,
        senderId: req.userId,
        clientId: crypto.randomUUID(),
        type: 'text',
        text: summary,
      });
      await BusinessProfile.updateOne({ _id: doc._id }, { $inc: { inquiriesCount: 1 } }).exec();
      emitter.toConversation(conversation.id, 'message:new', message);
      res.status(201).json({ conversationId: conversation.id, message });
    }),
  );

  router.post(
    '/:userId/appointments',
    validate(appointmentInputSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const bizUid = parseObjectId(req.params.userId ?? '', 'business user ID').toString();
      if (await areUsersBlocked(req.userId, bizUid)) {
        throw new HttpError(403, 'BLOCKED', 'Cannot message this business while blocked');
      }
      const doc = await BusinessProfile.findOne({ userId: bizUid, enabled: true }).exec();
      if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Business profile not found');
      const customer = await User.findById(req.userId, { name: 1 }).lean();
      const body = req.body as z.infer<typeof appointmentInputSchema>;
      const appt = {
        id: `appt_${crypto.randomBytes(4).toString('hex')}`,
        customerId: req.userId,
        customerName: customer?.name ?? 'Customer',
        startsAt: body.startsAt,
        note: body.note,
        status: 'requested' as const,
        createdAt: new Date().toISOString(),
      };
      const { conversation } = await conversationService.createDirect(req.userId, bizUid);
      doc.appointments = [appt, ...(doc.appointments ?? [])].slice(0, 100);
      doc.markModified('appointments');
      await doc.save();
      const { message } = await messageService.create({
        conversationId: conversation.id,
        senderId: req.userId,
        clientId: crypto.randomUUID(),
        type: 'text',
        text: `Appointment request: ${new Date(body.startsAt).toLocaleString()}${body.note ? ` — ${body.note}` : ''}`,
      });
      emitter.toConversation(conversation.id, 'message:new', message);
      res.status(201).json(appt);
    }),
  );

  return router;
}
