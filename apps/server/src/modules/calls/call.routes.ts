import crypto from 'node:crypto';
import {
  callRejectPushSchema,
  createCallLinkSchema,
  type CallHistoryItemDTO,
  type CallLinkDTO,
  type CreateCallLinkInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { deriveSubKey } from '../../lib/secrets.js';
import type { StorageService } from '../../lib/storage.js';
import { validate } from '../../lib/validate.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { Message } from '../messages/message.model.js';
import { parseObjectId } from '../messages/message.service.js';
import { areUsersBlocked } from '../safety/blocks.js';
import { User, sanitizePeerUser } from '../users/user.model.js';
import type { CallService } from './call.service.js';
import { CallLink } from './callLink.model.js';
import type { IceService } from './ice.service.js';

export interface CallRouterDeps {
  redis?: Redis;
  requireAuth: RequestHandler;
  iceService: IceService;
  callService: CallService;
  conversationService: ConversationService;
  storage?: StorageService;
  pushSigningSecret?: string;
}

export function signCallRejectToken(callId: string, userId: string, secret: string, expSec: number): string {
  const derivedKey = deriveSubKey(secret, 'relay:call-reject');
  const hmac = crypto
    .createHmac('sha256', derivedKey)
    .update(`call-reject:${callId}:${userId}:${expSec}`)
    .digest('base64url');
  return `${expSec}.${hmac}`;
}

export function verifyCallRejectToken(callId: string, userId: string, token: string, secret: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expRaw, sig] = parts;
  if (!expRaw || !sig || !/^\d+$/.test(expRaw)) return false;
  const expSec = Number.parseInt(expRaw, 10);
  if (!Number.isFinite(expSec) || expSec < Math.floor(Date.now() / 1000)) return false;
  const expected = signCallRejectToken(callId, userId, secret, expSec);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createCallRouter({
  redis,
  requireAuth,
  iceService,
  callService,
  conversationService,
  storage,
  pushSigningSecret,
}: CallRouterDeps): Router {
  const router = Router();
  const rejectPushLimit = rateLimit(redis, 'calls:reject-push', 20, 60, { scope: 'ip' });
  const createLinkLimit = rateLimit(redis, 'calls:create-link', 15, 60, { scope: 'userOrIp' });
  const joinLinkLimit = rateLimit(redis, 'calls:join-link', 20, 60, { scope: 'userOrIp' });

  // Dedicated HMAC-authenticated endpoint so Service Worker "Decline" works without Bearer token.
  router.post(
    '/:callId/reject-push',
    rejectPushLimit,
    validate(callRejectPushSchema),
    asyncHandler(async (req, res) => {
      const callId = req.params.callId ?? '';
      const body = req.body as { userId: string; rejectToken: string };
      if (
        !pushSigningSecret ||
        !verifyCallRejectToken(callId, body.userId, body.rejectToken, pushSigningSecret)
      ) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Invalid reject token');
      }
      await callService.reject(body.userId, callId);
      res.status(200).json({ ok: true });
    }),
  );

  router.use(requireAuth);

  // Mount call links before /:callId wildcard routes.
  router.get(
    '/links',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const docs = await CallLink.find({
        createdBy: parseObjectId(req.userId, 'user ID'),
        expiresAt: { $gt: new Date() },
      })
        .sort({ createdAt: -1 })
        .limit(30)
        .exec();
      const items: CallLinkDTO[] = docs.map((d) => ({
        id: d._id.toString(),
        code: d.code,
        title: d.title,
        kind: d.kind,
        scheduledFor: d.scheduledFor ? d.scheduledFor.toISOString() : null,
        conversationId: d.conversationId ? d.conversationId.toString() : null,
        createdBy: d.createdBy.toString(),
        createdAt: d.createdAt.toISOString(),
      }));
      res.status(200).json(items);
    }),
  );

  router.post(
    '/links',
    createLinkLimit,
    validate(createCallLinkSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const body = req.body as CreateCallLinkInput;
      const code = crypto.randomBytes(12).toString('base64url');
      const maxScheduledMs = Date.now() + 90 * 24 * 3600_000;
      if (body.scheduledFor && new Date(body.scheduledFor).getTime() > maxScheduledMs) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Call links cannot be scheduled more than 90 days ahead');
      }
      const baseTime = body.scheduledFor ? new Date(body.scheduledFor) : new Date();
      const expiresAt = new Date(Math.max(Date.now(), baseTime.getTime()) + 7 * 24 * 3600_000);
      if (body.conversationId) {
        await conversationService.assertMember(body.conversationId, req.userId);
      }
      const doc = await CallLink.create({
        code,
        title: body.title,
        kind: body.kind,
        scheduledFor: body.scheduledFor ? new Date(body.scheduledFor) : null,
        conversationId: body.conversationId ? parseObjectId(body.conversationId, 'conversation ID') : null,
        createdBy: parseObjectId(req.userId, 'user ID'),
        expiresAt,
      });
      const dto: CallLinkDTO = {
        id: doc._id.toString(),
        code: doc.code,
        title: doc.title,
        kind: doc.kind,
        scheduledFor: doc.scheduledFor ? doc.scheduledFor.toISOString() : null,
        conversationId: doc.conversationId ? doc.conversationId.toString() : null,
        createdBy: doc.createdBy.toString(),
        createdAt: doc.createdAt.toISOString(),
      };
      res.status(201).json(dto);
    }),
  );

  router.get(
    '/links/:code',
    joinLinkLimit,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const code = (req.params.code ?? '').trim();
      const doc = await CallLink.findOne({ code, expiresAt: { $gt: new Date() } }).exec();
      if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Call link not found or expired');

      const actorOid = parseObjectId(req.userId, 'user ID');
      const creatorId = doc.createdBy.toString();
      if (creatorId !== req.userId) {
        const [actorUser, creatorUser] = await Promise.all([
          User.findById(actorOid, { isDemo: 1, isGuest: 1 }).lean(),
          User.findById(doc.createdBy, { isDemo: 1, isGuest: 1 }).lean(),
        ]);
        if (!actorUser || !creatorUser) {
          throw new HttpError(404, 'NOT_FOUND', 'Call link not found or expired');
        }
        if (actorUser.isDemo !== creatorUser.isDemo) {
          throw new HttpError(403, 'FORBIDDEN', 'Cannot join this call link');
        }
        if (await areUsersBlocked(req.userId, creatorId)) {
          throw new HttpError(403, 'FORBIDDEN', 'Cannot join this call link');
        }
      }
      if (!doc.conversationId) {
        const room = await Conversation.create({
          type: 'group',
          name: doc.title.slice(0, 50),
          isEphemeralRoom: true,
          expiresAt: doc.expiresAt,
          members: [{ userId: doc.createdBy, role: 'admin', joinedAt: new Date() }],
        });
        doc.conversationId = room._id;
        await doc.save();
        await Conversation.updateOne(
          { _id: doc.conversationId, 'members.userId': { $ne: actorOid } },
          { $push: { members: { userId: actorOid, role: 'member', joinedAt: new Date() } } },
        ).exec();
      } else {
        const conv = await Conversation.findById(doc.conversationId, {
          isEphemeralRoom: 1,
          expiresAt: 1,
          'members.userId': 1,
        }).lean();
        if (!conv) {
          throw new HttpError(404, 'NOT_FOUND', 'Conversation for call link no longer exists');
        }
        if (conv.isEphemeralRoom && conv.expiresAt && conv.expiresAt.getTime() <= Date.now()) {
          throw new HttpError(404, 'NOT_FOUND', 'Call link has expired');
        }
        const isMember = conv.members.some((m) => m.userId.toString() === req.userId);
        if (!isMember && !conv.isEphemeralRoom) {
          throw new HttpError(
            403,
            'FORBIDDEN',
            'Only existing members of this chat can join this call link',
          );
        }
        if (!isMember && conv.isEphemeralRoom) {
          await Conversation.updateOne(
            { _id: doc.conversationId, 'members.userId': { $ne: actorOid } },
            { $push: { members: { userId: actorOid, role: 'member', joinedAt: new Date() } } },
          ).exec();
        }
      }

      const dto: CallLinkDTO = {
        id: doc._id.toString(),
        code: doc.code,
        title: doc.title,
        kind: doc.kind,
        scheduledFor: doc.scheduledFor ? doc.scheduledFor.toISOString() : null,
        conversationId: doc.conversationId.toString(),
        createdBy: doc.createdBy.toString(),
        createdAt: doc.createdAt.toISOString(),
      };
      res.status(200).json(dto);
    }),
  );

  router.get(
    '/ice-servers',
    asyncHandler(async (_req, res) => {
      const result = await iceService.getIceServers();
      res.status(200).json(result);
    }),
  );

  router.get(
    '/incoming',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const calls = await callService.getPendingIncomingForUser(req.userId);
      res.status(200).json({ calls });
    }),
  );

  router.get(
    '/history',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');
      const actorHex = actorOid.toString();

      const now = new Date();
      const convs = await Conversation.find({
        members: {
          $elemMatch: {
            userId: actorOid,
            $or: [{ hiddenAt: null }, { hiddenAt: { $exists: false } }],
          },
        },
        $or: [{ isEphemeralRoom: { $ne: true } }, { expiresAt: { $gt: now } }],
      })
        .select({ _id: 1, type: 1, name: 1, members: 1 })
        .lean();
      if (convs.length === 0) {
        res.status(200).json([] satisfies CallHistoryItemDTO[]);
        return;
      }

      const convMap = new Map(convs.map((c) => [c._id.toString(), c]));
      const convIds = convs.map((c) => c._id);

      const messages = await Message.find({
        conversationId: { $in: convIds },
        type: 'call',
        callInfo: { $ne: null },
        deletedFor: { $ne: actorOid },
      })
        .sort({ createdAt: -1 })
        .limit(80)
        .lean();

      const visibleMessages = messages
        .filter((m) => {
          const conv = convMap.get(m.conversationId.toString());
          const mem = conv?.members.find((x) => x.userId.toString() === actorHex);
          return !mem?.clearedBefore || m.createdAt.getTime() > mem.clearedBefore.getTime();
        })
        .slice(0, 50);

      const peerIds = new Set<string>();
      for (const m of visibleMessages) {
        const conv = convMap.get(m.conversationId.toString());
        if (conv?.type === 'direct') {
          const other = conv.members.find((mem) => mem.userId.toString() !== actorHex);
          if (other) peerIds.add(other.userId.toString());
        } else if (m.senderId && m.senderId.toString() !== actorHex) {
          peerIds.add(m.senderId.toString());
        }
      }

      const peerUsers =
        peerIds.size > 0
          ? await User.find({ _id: { $in: Array.from(peerIds) } }).exec()
          : [];
      const avatarKeys = peerUsers.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
      const avatarMap =
        storage && avatarKeys.length > 0
          ? await storage.getDownloadUrls(avatarKeys)
          : new Map<string, string>();
      const peerMap = new Map(
        peerUsers.map((u) => [
          u._id.toString(),
          sanitizePeerUser(u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null)),
        ]),
      );

      const items: CallHistoryItemDTO[] = visibleMessages
        .filter((m) => m.callInfo != null)
        .map((m) => {
          const conv = convMap.get(m.conversationId.toString());
          const convType = conv?.type ?? 'direct';
          let peerId: string | null = null;
          if (convType === 'direct' && conv) {
            peerId = conv.members.find((mem) => mem.userId.toString() !== actorHex)?.userId.toString() ?? null;
          } else if (m.senderId && m.senderId.toString() !== actorHex) {
            peerId = m.senderId.toString();
          }
          const direction = m.senderId?.toString() === actorHex ? 'outgoing' : 'incoming';
          return {
            messageId: m._id.toString(),
            callId: m.callInfo!.callId,
            conversationId: m.conversationId.toString(),
            conversationType: convType,
            conversationName: conv?.name ?? null,
            peer: peerId ? (peerMap.get(peerId) ?? null) : null,
            kind: m.callInfo!.kind,
            status: m.callInfo!.status,
            direction,
            durationSec: m.callInfo!.durationSec,
            createdAt: m.createdAt.toISOString(),
          };
        });

      res.status(200).json(items);
    }),
  );

  router.post(
    '/:callId/reject',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      await callService.reject(req.userId, req.params.callId ?? '');
      res.status(200).json({ ok: true });
    }),
  );

  router.get(
    '/active/:conversationId',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const conversationId = req.params.conversationId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const call = await callService.getActiveForConversation(conversationId);
      res.status(200).json({ call });
    }),
  );

  return router;
}
