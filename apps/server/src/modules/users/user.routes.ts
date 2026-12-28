import {
  closeFriendsSchema,
  normalizePhone,
  updateProfileSchema,
  type UpdateProfileInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { assertKeyOwnedBy, type StorageService } from '../../lib/storage.js';
import { validate } from '../../lib/validate.js';
import type { PresenceService, RealtimeEmitter } from '../../realtime/types.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { parseObjectId, type MessageService } from '../messages/message.service.js';
import { AuditLog } from '../safety/auditLog.model.js';
import { User } from './user.model.js';

export interface UserRouterDeps {
  requireAuth: RequestHandler;
  presence: PresenceService;
  storage?: StorageService;
  emitter?: RealtimeEmitter;
  conversationService?: ConversationService;
  messageService?: MessageService;
}

const SEARCH_LIMIT = 20;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createUserRouter({
  requireAuth,
  presence,
  storage,
  emitter,
  conversationService,
  messageService,
}: UserRouterDeps): Router {
  const router = Router();

  router.get(
    '/search',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actor = await User.findById(actorOid, { isDemo: 1 }).lean();
      if (!actor || actor.isDemo) {
        res.status(200).json([]);
        return;
      }

      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
      if (!rawQ) {
        res.status(200).json([]);
        return;
      }

      const escaped = escapeRegExp(rawQ);
      const exactEmail = rawQ.toLowerCase();

      const cleanHandle = rawQ.replace(/^@/, '').toLowerCase();
      const escapedHandle = escapeRegExp(cleanHandle);
      const digitsOnly = rawQ.replace(/\D/g, '');
      const normalizedPhone = normalizePhone(rawQ);

      const orFilters: Record<string, unknown>[] = [
        { email: exactEmail },
        { username: { $regex: `^${escapedHandle}`, $options: 'i' } },
        { name: { $regex: `^${escaped}`, $options: 'i' } },
      ];
      if (normalizedPhone) {
        orFilters.push({ phone: normalizedPhone });
      }
      if (digitsOnly.length >= 7) {
        orFilters.push({ phone: { $regex: `${escapeRegExp(digitsOnly)}$` } });
      }

      const users = await User.find({
        _id: { $ne: actorOid },
        isDemo: false,
        isBot: false,
        isGuest: { $ne: true },
        $or: orFilters,
      })
        .limit(SEARCH_LIMIT)
        .exec();

      if (users.length === 0) {
        res.status(200).json([]);
        return;
      }

      const avatarKeys = users.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const [onlineMap, avatarMap] = await Promise.all([
        presence.isOnline(users.map((u) => u._id.toString())),
        storage && avatarKeys.length > 0 ? storage.getDownloadUrls(avatarKeys) : Promise.resolve(new Map<string, string>()),
      ]);
      const result = users.map((u) => ({
        ...u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null),
        online: Boolean(onlineMap[u._id.toString()]),
      }));

      res.status(200).json(result);
    }),
  );

  router.patch(
    '/me',
    requireAuth,
    validate(updateProfileSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actorHex = actorOid.toString();
      const input = req.body as UpdateProfileInput;

      const user = await User.findById(actorOid).exec();
      if (!user) {
        throw new HttpError(404, 'NOT_FOUND', 'User not found');
      }

      if (input.name !== undefined) {
        user.name = input.name;
      }

      if (input.username !== undefined) {
        if (input.username === null) {
          user.username = undefined;
        } else {
          const clash = await User.exists({
            username: input.username,
            _id: { $ne: actorOid },
          });
          if (clash) {
            throw new HttpError(409, 'USERNAME_TAKEN', 'That username is already taken');
          }
          user.username = input.username;
        }
      }

      if (input.phone !== undefined) {
        if (input.phone === null) {
          user.phone = undefined;
        } else {
          const clash = await User.exists({
            phone: input.phone,
            _id: { $ne: actorOid },
          });
          if (clash) {
            throw new HttpError(409, 'PHONE_TAKEN', 'That phone number is already linked to another account');
          }
          user.phone = input.phone;
        }
      }

      if (input.websiteLink !== undefined) {
        user.websiteLink = input.websiteLink === null ? undefined : input.websiteLink;
      }

      if (input.bio !== undefined) {
        user.bio = input.bio === null || input.bio === '' ? undefined : input.bio;
      }

      if (input.privacy !== undefined) {
        user.privacy = {
          showLastSeen: input.privacy.showLastSeen ?? user.privacy?.showLastSeen ?? 'everyone',
          sendReadReceipts: input.privacy.sendReadReceipts ?? user.privacy?.sendReadReceipts ?? true,
        };
      }

      let prevAvatarToDelete: string | undefined;
      if (input.avatarKey !== undefined) {
        const prevKey = user.avatarKey;
        if (input.avatarKey === null) {
          user.avatarKey = undefined;
        } else {
          assertKeyOwnedBy(input.avatarKey, actorHex, 'avatar');
          user.avatarKey = input.avatarKey;
        }
        if (prevKey && prevKey !== user.avatarKey) {
          prevAvatarToDelete = prevKey;
        }
      }

      await user.save();
      if (prevAvatarToDelete && storage) {
        await storage.deleteKeys([prevAvatarToDelete]).catch(() => undefined);
      }
      const avatarUrl =
        user.avatarKey && storage ? await storage.getDownloadUrl(user.avatarKey) : null;
      const publicUser = user.toPublic(avatarUrl);

      if (emitter) {
        emitter.toUser(actorHex, 'user:updated', publicUser);
        if (conversationService) {
          const peerIds = await conversationService.getPeerUserIds(actorHex);
          for (const peerId of peerIds) {
            emitter.toUser(peerId, 'user:updated', publicUser);
          }
        }
      }

      res.status(200).json(publicUser);
    }),
  );

  router.get(
    '/me/starred',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      if (!messageService) {
        res.status(200).json([]);
        return;
      }
      const messages = await messageService.listStarred(req.userId);
      res.status(200).json(messages);
    }),
  );

  router.get(
    '/me/blocks',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actor = await User.findById(actorOid, { blockedUserIds: 1 }).lean();
      const ids = actor?.blockedUserIds ?? [];
      if (ids.length === 0) {
        res.status(200).json([]);
        return;
      }
      const blockedUsers = await User.find({ _id: { $in: ids } }).exec();
      const avatarKeys = blockedUsers.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const avatarMap =
        storage && avatarKeys.length > 0
          ? await storage.getDownloadUrls(avatarKeys)
          : new Map<string, string>();
      res.status(200).json(
        blockedUsers.map((u) =>
          u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null),
        ),
      );
    }),
  );

  router.post(
    '/me/blocks/:userId',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const targetOid = parseObjectId(req.params.userId ?? '', 'target user ID');
      if (actorOid.toString() === targetOid.toString()) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot block yourself');
      }
      const targetExists = await User.exists({ _id: targetOid });
      if (!targetExists) {
        throw new HttpError(404, 'NOT_FOUND', 'User not found');
      }
      await User.updateOne({ _id: actorOid }, { $addToSet: { blockedUserIds: targetOid } });
      res.status(200).json({ ok: true, blocked: true });
    }),
  );

  router.delete(
    '/me/blocks/:userId',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const targetOid = parseObjectId(req.params.userId ?? '', 'target user ID');
      await User.updateOne({ _id: actorOid }, { $pull: { blockedUserIds: targetOid } });
      res.status(200).json({ ok: true, blocked: false });
    }),
  );

  router.get(
    '/me/close-friends',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actor = await User.findById(actorOid, { closeFriendIds: 1 }).lean();
      const ids = actor?.closeFriendIds ?? [];
      if (ids.length === 0) {
        res.status(200).json([]);
        return;
      }
      const friends = await User.find({ _id: { $in: ids } }).exec();
      const avatarKeys = friends.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const avatarMap =
        storage && avatarKeys.length > 0
          ? await storage.getDownloadUrls(avatarKeys)
          : new Map<string, string>();
      res.status(200).json(
        friends.map((u) => u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null)),
      );
    }),
  );

  router.put(
    '/me/close-friends',
    requireAuth,
    validate(closeFriendsSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const body = req.body as { userIds: string[] };
      const uniqueOids = Array.from(
        new Set(body.userIds.map((id) => parseObjectId(id, 'friend ID').toString())),
      )
        .filter((hex) => hex !== actorOid.toString())
        .map((hex) => parseObjectId(hex, 'friend ID'));
      await User.updateOne({ _id: actorOid }, { $set: { closeFriendIds: uniqueOids } });
      res.status(200).json({ ok: true, count: uniqueOids.length });
    }),
  );

  router.get(
    '/me/audit-log',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorOid = parseObjectId(req.userId, 'user ID');
      const logs = await AuditLog.find({ userId: actorOid })
        .sort({ createdAt: -1 })
        .limit(50)
        .exec();
      res.status(200).json(logs.map((l) => l.toDTO()));
    }),
  );

  return router;
}
