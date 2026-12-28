import { contactInputSchema } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import type { StorageService } from '../../lib/storage.js';
import { validate } from '../../lib/validate.js';
import type { PresenceService } from '../../realtime/types.js';
import { parseObjectId } from '../messages/message.service.js';
import { User } from './user.model.js';

export interface ContactsRouterDeps {
  requireAuth: RequestHandler;
  presence: PresenceService;
  storage?: StorageService;
}

export function createContactsRouter({
  requireAuth,
  presence,
  storage,
}: ContactsRouterDeps): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actor = await User.findById(actorOid, { contactUserIds: 1 }).lean();
      const ids = actor?.contactUserIds ?? [];
      if (ids.length === 0) {
        res.status(200).json([]);
        return;
      }
      const contacts = await User.find({ _id: { $in: ids } }).sort({ name: 1 }).exec();
      const avatarKeys = contacts.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const [onlineMap, avatarMap] = await Promise.all([
        presence.isOnline(contacts.map((u) => u._id.toString())),
        storage && avatarKeys.length > 0
          ? storage.getDownloadUrls(avatarKeys)
          : Promise.resolve(new Map<string, string>()),
      ]);
      res.status(200).json(
        contacts.map((u) => ({
          ...u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null),
          online: Boolean(onlineMap[u._id.toString()]),
        })),
      );
    }),
  );

  router.post(
    '/',
    validate(contactInputSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const targetOid = parseObjectId((req.body as { userId: string }).userId, 'contact user ID');
      if (actorOid.toString() === targetOid.toString()) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot add yourself as a contact');
      }
      const target = await User.findById(targetOid).exec();
      if (!target || target.isDemo || target.isGuest) {
        throw new HttpError(404, 'NOT_FOUND', 'User not found');
      }
      await User.updateOne({ _id: actorOid }, { $addToSet: { contactUserIds: targetOid } });
      const avatarUrl =
        target.avatarKey && storage ? await storage.getDownloadUrl(target.avatarKey) : null;
      res.status(201).json(target.toPublic(avatarUrl));
    }),
  );

  router.delete(
    '/:userId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const targetOid = parseObjectId(req.params.userId ?? '', 'contact user ID');
      await User.updateOne({ _id: actorOid }, { $pull: { contactUserIds: targetOid } });
      res.status(204).send();
    }),
  );

  return router;
}
