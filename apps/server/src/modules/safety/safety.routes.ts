import crypto from 'node:crypto';
import {
  createReportSchema,
  scamAlertSchema,
  type CreateReportInput,
  type ScamAlertEventDTO,
  type ScamAlertInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { parseObjectId, type MessageService } from '../messages/message.service.js';
import type { PushService } from '../push/push.service.js';
import { User } from '../users/user.model.js';
import { AuditLog } from './auditLog.model.js';
import { areUsersBlocked } from './blocks.js';
import { Report } from './report.model.js';

export interface SafetyRouterDeps {
  redis: Redis;
  requireAuth: RequestHandler;
  emitter?: RealtimeEmitter;
  pushService?: PushService;
  conversationService?: ConversationService;
  messageService?: MessageService;
}

const SCAM_LABELS: Record<ScamAlertInput['category'], string> = {
  digital_arrest: 'Digital Arrest Scam',
  otp_remote_access: 'OTP / Remote-Access Scam',
  upi_payment_trap: 'UPI / QR Payment Trap',
  malicious_link: 'Phishing / APK Link',
};

export function createSafetyRouter({
  redis,
  requireAuth,
  emitter,
  pushService,
  conversationService,
  messageService,
}: SafetyRouterDeps): Router {
  const router = Router();
  const reportLimit = rateLimit(redis, 'reports', 10, 60);
  const scamAlertLimit = rateLimit(redis, 'scam-alert', 20, 60);

  router.use(requireAuth);

  router.post(
    '/',
    reportLimit,
    validate(createReportSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const reporterId = parseObjectId(req.userId, 'user ID');
      const input = req.body as CreateReportInput;
      const doc = await Report.create({
        reporterId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.details ?? '',
        status: 'open',
      });
      res.status(201).json(doc.toDTO());
    }),
  );

  router.get(
    '/mine',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const reporterId = parseObjectId(req.userId, 'user ID');
      const docs = await Report.find({ reporterId }).sort({ createdAt: -1 }).limit(50).exec();
      res.status(200).json(docs.map((d) => d.toDTO()));
    }),
  );

  router.post(
    '/scam-alert',
    scamAlertLimit,
    validate(scamAlertSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const input = req.body as ScamAlertInput;

      const actor = await User.findById(actorOid, { name: 1, guardianUserId: 1 }).lean();
      if (!actor) {
        throw new HttpError(404, 'NOT_FOUND', 'User not found');
      }

      await AuditLog.create({
        userId: actorOid,
        action: 'scam_shield_alert',
        meta: {
          source: input.source,
          category: input.category,
          score: input.score,
          suspectUserId: input.suspectUserId ?? null,
          conversationId: input.conversationId ?? null,
        },
      }).catch(() => undefined);

      const guardianId = actor.guardianUserId ? actor.guardianUserId.toString() : null;
      let guardianName: string | null = null;
      let guardianNotified = false;
      const categoryLabel = SCAM_LABELS[input.category];

      if (guardianId && guardianId !== req.userId && !(await areUsersBlocked(req.userId, guardianId))) {
        const guardian = await User.findById(guardianId, { name: 1 }).lean();
        if (guardian) {
          guardianName = guardian.name;
          guardianNotified = true;
          const nowIso = new Date().toISOString();
          const excerptClean = input.excerpt.trim().slice(0, 180);
          let alertConvId: string | null = null;

          if (conversationService && messageService) {
            try {
              const { conversation: conv } = await conversationService.createDirect(
                req.userId,
                guardianId,
              );
              alertConvId = conv.id;
              const signalLine =
                input.signals.length > 0 ? `\nSignals: ${input.signals.join(', ')}` : '';
              const excerptLine = excerptClean ? `\nExcerpt: "${excerptClean}"` : '';
              const { message } = await messageService.create({
                conversationId: conv.id,
                senderId: req.userId,
                clientId: crypto.randomUUID(),
                type: 'text',
                text: `🛡️ Family Scam Shield Alert: ${actor.name} may be targeted by a ${categoryLabel} (${input.source}, risk ${input.score}/100).${signalLine}${excerptLine}\nPlease call them directly to check in.`,
              });
              emitter?.toConversation(conv.id, 'message:new', message);
            } catch {
              // Keep real-time alert & push firing even if direct message fails (e.g. blocked).
            }
          }

          const eventPayload: ScamAlertEventDTO = {
            fromUserId: req.userId,
            fromUserName: actor.name,
            source: input.source,
            category: input.category,
            score: input.score,
            signals: input.signals,
            excerpt: excerptClean,
            conversationId: alertConvId,
            createdAt: nowIso,
          };
          emitter?.toUser(guardianId, 'safety:scam-alert', eventPayload);

          if (pushService?.enabled) {
            void pushService
              .notifyUser(guardianId, {
                title: `Scam Shield Alert: ${actor.name}`,
                body: `Possible ${categoryLabel} detected during a ${input.source}. Check in now.`,
                url: alertConvId ? `/chat/${alertConvId}` : '/chat',
                tag: `scam-${req.userId}-${Date.now()}`,
                urgency: 'high',
                ttl: 300,
              })
              .catch(() => undefined);
          }
        }
      }

      res.status(201).json({ ok: true, guardianNotified, guardianName });
    }),
  );

  return router;
}
