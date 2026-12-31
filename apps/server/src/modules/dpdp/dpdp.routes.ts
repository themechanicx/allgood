import crypto from 'node:crypto';
import {
  DPDP_NOTICE_VERSION,
  dpdpConsentUpdateSchema,
  dpdpNomineeSchema,
  dpdpRequestSchema,
  type DpdpConsentDTO,
  type DpdpConsentUpdateInput,
  type DpdpNomineeInput,
  type DpdpPolicyDTO,
  type DpdpRequestInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { recordSecurityAudit } from '../../lib/audit.js';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import { parseObjectId } from '../messages/message.service.js';
import type { PushService } from '../push/push.service.js';
import { User, type IDpdpConsent } from '../users/user.model.js';
import { DpdpRequest } from './dpdpRequest.model.js';

export interface DpdpRouterDeps {
  redis?: Redis;
  requireAuth: RequestHandler;
  pushService?: PushService;
}

const SUBPROCESSORS: DpdpPolicyDTO['subprocessors'] = [
  { name: 'Vercel', purpose: 'Web app hosting & edge routing', region: 'Global CDN (incl. India PoPs)', optional: false },
  { name: 'Render', purpose: 'API & real-time WebSocket backend', region: 'Global / US-EU-SG', optional: false },
  { name: 'MongoDB Atlas', purpose: 'Encrypted account, message & log database', region: 'Configured cluster region', optional: false },
  { name: 'Redis', purpose: 'Presence, rate limiting & translation cache', region: 'Configured cluster region', optional: false },
  { name: 'Cloudflare R2', purpose: 'Encrypted media & attachment object storage', region: 'Global / Auto', optional: true },
  { name: 'Google (Sign-In, FCM & Gemini AI)', purpose: 'Optional OAuth login, Android push & AI helpers', region: 'Global / US', optional: true },
  { name: 'MyMemory Translation API', purpose: 'Optional fallback translation for Live Dub', region: 'EU', optional: true },
  { name: 'Tenor (Google)', purpose: 'Optional GIF search queries', region: 'Global / US', optional: true },
];

function toConsentDto(consent?: IDpdpConsent | null): DpdpConsentDTO {
  return {
    noticeVersion: consent?.noticeVersion || DPDP_NOTICE_VERSION,
    consentedAt: consent?.consentedAt ? new Date(consent.consentedAt).toISOString() : null,
    ageConfirmed18Plus: Boolean(consent?.ageConfirmed18Plus),
    optionalConsents: {
      aiAndTranslation: consent?.optionalConsents?.aiAndTranslation ?? true,
      pushNotifications: consent?.optionalConsents?.pushNotifications ?? true,
      scamShieldGuardian: consent?.optionalConsents?.scamShieldGuardian ?? true,
    },
    nomineeName: consent?.nomineeName ?? null,
    nomineeContact: consent?.nomineeContact ?? null,
  };
}

function makeTicketId(): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DPDP-${day}-${rand}`;
}

export function createDpdpRouter({ redis, requireAuth, pushService }: DpdpRouterDeps): Router {
  const router = Router();
  const requestLimit = rateLimit(redis, 'dpdp:requests', 5, 60, { scope: 'userOrIp' });

  router.get('/policy', (_req, res) => {
    const policy: DpdpPolicyDTO = {
      noticeVersion: DPDP_NOTICE_VERSION,
      privacyContact: {
        name: (process.env.PRIVACY_CONTACT_NAME || 'allgood? Privacy & Grievance Desk').trim(),
        email: (process.env.PRIVACY_CONTACT_EMAIL || 'privacy@allgood-app.example').trim(),
        grievanceSlaDays: 30,
      },
      retention: {
        securityLogsDays: 365,
        inactiveAccountNoticeHours: 48,
        inactiveAccountYears: 3,
      },
      subprocessors: SUBPROCESSORS,
      breachNotice: (process.env.DPDP_BREACH_NOTICE || '').trim() || null,
    };
    res.status(200).json(policy);
  });

  router.use(requireAuth);

  router.get(
    '/consent',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const user = await User.findById(actorOid, { dpdpConsent: 1 }).lean();
      if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');
      res.status(200).json(toConsentDto(user.dpdpConsent));
    }),
  );

  router.patch(
    '/consent',
    validate(dpdpConsentUpdateSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const input = req.body as DpdpConsentUpdateInput;
      const user = await User.findById(actorOid, { dpdpConsent: 1, guardianUserId: 1 }).exec();
      if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');

      const updateFields: Record<string, unknown> = {};
      if (typeof input.aiAndTranslation === 'boolean') {
        updateFields['dpdpConsent.optionalConsents.aiAndTranslation'] = input.aiAndTranslation;
      }
      if (typeof input.pushNotifications === 'boolean') {
        updateFields['dpdpConsent.optionalConsents.pushNotifications'] = input.pushNotifications;
        if (!input.pushNotifications) {
          updateFields.pushSubscriptions = [];
          updateFields.fcmTokens = [];
        }
      }
      if (typeof input.scamShieldGuardian === 'boolean') {
        updateFields['dpdpConsent.optionalConsents.scamShieldGuardian'] = input.scamShieldGuardian;
        if (!input.scamShieldGuardian) {
          updateFields.guardianUserId = null;
        }
      }

      const updateQuery: Record<string, unknown> = { $set: updateFields };
      if (input.pushNotifications === false) {
        updateQuery.$inc = { nativePushEpoch: 1 };
      }

      const updated = await User.findByIdAndUpdate(actorOid, updateQuery, {
        new: true,
        projection: { dpdpConsent: 1 },
      }).lean();

      if (input.pushNotifications === false) {
        pushService?.disconnectNativeStreams(req.userId);
      }

      recordSecurityAudit({
        actorId: req.userId,
        action: 'dpdp_consent_updated',
        ip: req.ip,
        outcome: 'success',
        meta: {
          ...(typeof input.aiAndTranslation === 'boolean'
            ? { aiAndTranslation: input.aiAndTranslation }
            : {}),
          ...(typeof input.pushNotifications === 'boolean'
            ? { pushNotifications: input.pushNotifications }
            : {}),
          ...(typeof input.scamShieldGuardian === 'boolean'
            ? { scamShieldGuardian: input.scamShieldGuardian }
            : {}),
        },
        log: req.log,
      });

      res.status(200).json(toConsentDto(updated?.dpdpConsent));
    }),
  );

  router.put(
    '/nominee',
    validate(dpdpNomineeSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const input = req.body as DpdpNomineeInput;
      const cleanName = input.nomineeName?.trim() || null;
      const cleanContact = input.nomineeContact?.trim() || null;
      if ((cleanName && !cleanContact) || (!cleanName && cleanContact)) {
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Provide both nominee name and contact, or leave both blank to clear',
        );
      }

      const updated = await User.findByIdAndUpdate(
        actorOid,
        {
          $set: {
            'dpdpConsent.nomineeName': cleanName,
            'dpdpConsent.nomineeContact': cleanContact,
          },
        },
        { new: true, projection: { dpdpConsent: 1 } },
      ).lean();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'User not found');

      recordSecurityAudit({
        actorId: req.userId,
        action: 'dpdp_nominee_updated',
        ip: req.ip,
        outcome: 'success',
        meta: { hasNominee: Boolean(cleanName) },
        log: req.log,
      });

      res.status(200).json(toConsentDto(updated.dpdpConsent));
    }),
  );

  router.post(
    '/requests',
    requestLimit,
    validate(dpdpRequestSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const input = req.body as DpdpRequestInput;
      const ticketId = makeTicketId();

      const doc = await DpdpRequest.create({
        ticketId,
        userId: actorOid,
        type: input.type,
        details: input.details,
        contactEmail: input.contactEmail ?? null,
        status: 'submitted',
      });

      recordSecurityAudit({
        actorId: req.userId,
        action: 'dpdp_request_submitted',
        targetId: ticketId,
        ip: req.ip,
        outcome: 'success',
        meta: { type: input.type },
        log: req.log,
      });

      res.status(201).json(doc.toDTO());
    }),
  );

  router.get(
    '/requests',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const docs = await DpdpRequest.find({ userId: actorOid })
        .sort({ createdAt: -1 })
        .limit(30)
        .exec();
      res.status(200).json(docs.map((d) => d.toDTO()));
    }),
  );

  return router;
}
