import type { CallHistoryItemDTO } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import type { StorageService } from '../../lib/storage.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { Message } from '../messages/message.model.js';
import { parseObjectId } from '../messages/message.service.js';
import { User } from '../users/user.model.js';
import type { CallService } from './call.service.js';
import type { IceService } from './ice.service.js';

export interface CallRouterDeps {
  requireAuth: RequestHandler;
  iceService: IceService;
  callService: CallService;
  conversationService: ConversationService;
  storage?: StorageService;
}

export function createCallRouter({
  requireAuth,
  iceService,
  callService,
  conversationService,
  storage,
}: CallRouterDeps): Router {
  const router = Router();
  router.use(requireAuth);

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
      const calls = callService.getPendingIncomingForUser(req.userId);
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

      const convs = await Conversation.find({ 'members.userId': actorOid })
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
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      const peerIds = new Set<string>();
      for (const m of messages) {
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
          u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null),
        ]),
      );

      const items: CallHistoryItemDTO[] = messages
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

  router.get(
    '/active/:conversationId',
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const conversationId = req.params.conversationId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const call = callService.getActiveForConversation(conversationId);
      res.status(200).json({ call });
    }),
  );

  return router;
}
