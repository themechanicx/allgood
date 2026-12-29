import {
  computePublicKeyFingerprint,
  registerDeviceKeySchema,
  type RegisterDeviceKeyInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import { parseObjectId } from '../messages/message.service.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { recordAuditLog } from '../safety/auditLog.model.js';
import { User } from '../users/user.model.js';
import { DeviceKey } from './deviceKey.model.js';

export function createKeyRouter({
  requireAuth,
  conversationService,
}: {
  requireAuth: RequestHandler;
  conversationService?: ConversationService;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.post(
    '/devices',
    validate(registerDeviceKeySchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const userOid = parseObjectId(req.userId, 'user ID');
      const input = req.body as RegisterDeviceKeyInput;
      // Extra guard: never persist a private JWK component.
      if ('d' in (input.publicKeyJwk as Record<string, unknown>)) {
        throw new HttpError(400, 'PRIVATE_KEY_REJECTED', 'Private keys must never be uploaded');
      }
      const fingerprint = await computePublicKeyFingerprint(input.publicKeyJwk);
      const doc = await DeviceKey.findOneAndUpdate(
        { userId: userOid, deviceId: input.deviceId },
        {
          $set: {
            deviceLabel: input.deviceLabel,
            publicKeyJwk: input.publicKeyJwk,
            fingerprint,
            revokedAt: null,
          },
        },
        { upsert: true, new: true },
      ).exec();
      await recordAuditLog(userOid, 'key_registered', {
        deviceId: input.deviceId,
        fingerprintPrefix: fingerprint.slice(0, 12),
      });
      res.status(201).json(doc.toDTO());
    }),
  );

  router.get(
    '/users/:userId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const targetOid = parseObjectId(req.params.userId ?? '', 'user ID');
      if (conversationService && req.userId !== targetOid.toString()) {
        const [actor, target] = await Promise.all([
          User.findById(parseObjectId(req.userId, 'user ID'), {
            isDemo: 1,
            demoPairId: 1,
            isGuest: 1,
          }).lean(),
          User.findById(targetOid, { isDemo: 1, demoPairId: 1, isGuest: 1 }).lean(),
        ]);
        if (!actor || !target || !conversationService.canTalk(actor, target)) {
          throw new HttpError(403, 'FORBIDDEN', 'Cannot fetch device keys for this user');
        }
      }
      const keys = await DeviceKey.find({ userId: targetOid, revokedAt: null })
        .sort({ updatedAt: -1 })
        .limit(20)
        .exec();
      res.status(200).json(keys.map((k) => k.toDTO()));
    }),
  );

  router.delete(
    '/devices/:deviceId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const userOid = parseObjectId(req.userId, 'user ID');
      const deviceId = (req.params.deviceId ?? '').trim();
      const updated = await DeviceKey.findOneAndUpdate(
        { userId: userOid, deviceId },
        { $set: { revokedAt: new Date() } },
        { new: true },
      ).exec();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Device key not found');
      await recordAuditLog(userOid, 'key_revoked', { deviceId });
      res.status(200).json({ ok: true, revokedAt: updated.revokedAt?.toISOString() ?? null });
    }),
  );

  return router;
}
