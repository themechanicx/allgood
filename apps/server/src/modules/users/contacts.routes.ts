import {
  addContactByPhoneSchema,
  contactInputSchema,
  normalizePhone,
  phoneLookupSchema,
  type AddContactByPhoneInput,
  type AddContactByPhoneResultDTO,
  type LookupPhonesResultDTO,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import type { StorageService } from '../../lib/storage.js';
import { validate } from '../../lib/validate.js';
import type { PresenceService } from '../../realtime/types.js';
import { parseObjectId } from '../messages/message.service.js';
import { PhoneInvite } from './phoneInvite.model.js';
import { sanitizePeerUser, User } from './user.model.js';

export interface ContactsRouterDeps {
  redis?: Redis;
  requireAuth: RequestHandler;
  presence: PresenceService;
  storage?: StorageService;
  webOrigin?: string;
}

export function createContactsRouter({
  redis,
  requireAuth,
  presence,
  storage,
  webOrigin = 'http://localhost:3000',
}: ContactsRouterDeps): Router {
  const router = Router();
  const lookupLimit = rateLimit(redis, 'contacts:lookup', 15, 60, { scope: 'userOrIp' });
  const byPhoneLimit = rateLimit(redis, 'contacts:by-phone', 20, 60, { scope: 'userOrIp' });
  const addContactLimit = rateLimit(redis, 'contacts:add', 30, 60, { scope: 'userOrIp' });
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
          ...sanitizePeerUser(u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null)),
          online: Boolean(onlineMap[u._id.toString()]),
        })),
      );
    }),
  );

  router.post(
    '/',
    addContactLimit,
    validate(contactInputSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const targetOid = parseObjectId((req.body as { userId: string }).userId, 'contact user ID');
      if (actorOid.toString() === targetOid.toString()) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot add yourself as a contact');
      }
      const [actor, target] = await Promise.all([
        User.findById(actorOid, { isDemo: 1 }).lean(),
        User.findById(targetOid).exec(),
      ]);
      if (!actor) throw new HttpError(401, 'UNAUTHORIZED', 'Account not found');
      if (!target || target.isDemo || target.isGuest) {
        throw new HttpError(404, 'NOT_FOUND', 'User not found');
      }
      if (actor.isDemo) {
        throw new HttpError(403, 'FORBIDDEN', 'Demo accounts cannot add real users as contacts');
      }
      await User.updateOne({ _id: actorOid }, { $addToSet: { contactUserIds: targetOid } });
      const avatarUrl =
        target.avatarKey && storage ? await storage.getDownloadUrl(target.avatarKey) : null;
      res.status(201).json(sanitizePeerUser(target.toPublic(avatarUrl)));
    }),
  );

  router.get(
    '/invites',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const invites = await PhoneInvite.find({ inviterId: actorOid })
        .sort({ updatedAt: -1 })
        .limit(100)
        .exec();
      res.status(200).json(invites.map((i) => i.toDTO(webOrigin)));
    }),
  );

  router.delete(
    '/invites/:inviteId',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const inviteOid = parseObjectId(req.params.inviteId ?? '', 'invite ID');
      await PhoneInvite.deleteOne({ _id: inviteOid, inviterId: actorOid });
      res.status(204).send();
    }),
  );

  router.post(
    '/lookup-phones',
    lookupLimit,
    validate(phoneLookupSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actor = await User.findById(actorOid, { isDemo: 1 }).lean();
      if (!actor || actor.isDemo) {
        res.status(200).json({ matched: [], unmatchedPhones: [] } satisfies LookupPhonesResultDTO);
        return;
      }

      const body = req.body as { phones: string[] };
      const normalizedSet = new Set<string>();
      for (const raw of body.phones) {
        const norm = normalizePhone(raw);
        if (norm) normalizedSet.add(norm);
      }
      const normalizedList = Array.from(normalizedSet).slice(0, 200);
      if (normalizedList.length === 0) {
        res.status(200).json({ matched: [], unmatchedPhones: [] } satisfies LookupPhonesResultDTO);
        return;
      }

      const users = await User.find({
        _id: { $ne: actorOid },
        isDemo: false,
        isBot: false,
        isGuest: { $ne: true },
        phone: { $in: normalizedList },
      }).exec();

      const matchedPhones = new Set(users.map((u) => u.phone).filter((p): p is string => Boolean(p)));
      const avatarKeys = users.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const [onlineMap, avatarMap] = await Promise.all([
        presence.isOnline(users.map((u) => u._id.toString())),
        storage && avatarKeys.length > 0
          ? storage.getDownloadUrls(avatarKeys)
          : Promise.resolve(new Map<string, string>()),
      ]);

      const payload: LookupPhonesResultDTO = {
        matched: users.map((u) => ({
          ...sanitizePeerUser(u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null)),
          online: Boolean(onlineMap[u._id.toString()]),
        })),
        unmatchedPhones: normalizedList.filter((p) => !matchedPhones.has(p)),
      };
      res.status(200).json(payload);
    }),
  );

  router.post(
    '/by-phone',
    byPhoneLimit,
    validate(addContactByPhoneSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actor = await User.findById(actorOid, { contactUserIds: 1, phone: 1, isDemo: 1 }).lean();
      if (!actor || actor.isDemo) {
        throw new HttpError(403, 'FORBIDDEN', 'Demo accounts cannot add contacts by phone');
      }

      const body = req.body as AddContactByPhoneInput;
      if (actor.phone && actor.phone === body.phone) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'That is your own phone number');
      }

      const target = await User.findOne({
        phone: body.phone,
        isDemo: false,
        isBot: false,
        isGuest: { $ne: true },
      }).exec();

      if (target) {
        const targetId = target._id.toString();
        const alreadyContact = (actor.contactUserIds ?? []).some((id) => id.toString() === targetId);
        if (!alreadyContact) {
          await User.updateOne({ _id: actorOid }, { $addToSet: { contactUserIds: target._id } });
        }
        const [onlineMap, avatarUrl] = await Promise.all([
          presence.isOnline([targetId]),
          target.avatarKey && storage ? storage.getDownloadUrl(target.avatarKey) : Promise.resolve(null),
        ]);
        const result: AddContactByPhoneResultDTO = {
          exists: true,
          alreadyContact,
          user: {
            ...sanitizePeerUser(target.toPublic(avatarUrl)),
            online: Boolean(onlineMap[targetId]),
          },
        };
        res.status(alreadyContact ? 200 : 201).json(result);
        return;
      }

      const invite = await PhoneInvite.findOneAndUpdate(
        { inviterId: actorOid, phone: body.phone },
        {
          $setOnInsert: {
            inviterId: actorOid,
            phone: body.phone,
            status: 'pending',
          },
          ...(body.displayName ? { $set: { displayName: body.displayName } } : {}),
        },
        { upsert: true, new: true },
      ).exec();

      const result: AddContactByPhoneResultDTO = {
        exists: false,
        phone: body.phone,
        invite: invite.toDTO(webOrigin),
      };
      res.status(200).json(result);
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
