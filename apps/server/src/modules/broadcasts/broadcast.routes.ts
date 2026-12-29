import crypto from 'node:crypto';
import {
  createBroadcastSchema,
  sendBroadcastSchema,
  type BroadcastListDTO,
  type CreateBroadcastInput,
  type SendBroadcastInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import type { StorageService } from '../../lib/storage.js';
import { validate } from '../../lib/validate.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { parseObjectId, type MessageService } from '../messages/message.service.js';
import { areUsersBlocked } from '../safety/blocks.js';
import { sanitizePeerUser, User } from '../users/user.model.js';
import { BroadcastList } from './broadcast.model.js';

export function createBroadcastRouter({
  redis,
  requireAuth,
  conversationService,
  messageService,
  emitter,
  storage,
}: {
  redis?: Redis;
  requireAuth: RequestHandler;
  conversationService: ConversationService;
  messageService: MessageService;
  emitter: RealtimeEmitter;
  storage?: StorageService;
}): Router {
  const router = Router();
  const sendBroadcastLimit = rateLimit(redis, 'broadcasts:send', 10, 60, { scope: 'userOrIp' });
  router.use(requireAuth);

  async function toDTOs(docs: Array<InstanceType<typeof BroadcastList>>): Promise<BroadcastListDTO[]> {
    const allIds = Array.from(
      new Set(docs.flatMap((d) => d.recipientIds.map((id) => id.toString()))),
    );
    const users = allIds.length > 0 ? await User.find({ _id: { $in: allIds } }).exec() : [];
    const avatarKeys = users.map((u) => u.avatarKey).filter((k): k is string => Boolean(k));
    const avatarMap =
      storage && avatarKeys.length > 0
        ? await storage.getDownloadUrls(avatarKeys)
        : new Map<string, string>();
    const userMap = new Map(
      users.map((u) => [
        u._id.toString(),
        sanitizePeerUser(u.toPublic(u.avatarKey ? (avatarMap.get(u.avatarKey) ?? null) : null)),
      ]),
    );
    return docs.map((d) => ({
      id: d._id.toString(),
      name: d.name,
      recipientIds: d.recipientIds.map((id) => id.toString()),
      recipients: d.recipientIds
        .map((id) => userMap.get(id.toString()))
        .filter((u): u is NonNullable<typeof u> => Boolean(u)),
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    }));
  }

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const ownerOid = parseObjectId(req.userId, 'user ID');
      const docs = await BroadcastList.find({ ownerId: ownerOid }).sort({ updatedAt: -1 }).exec();
      res.status(200).json(await toDTOs(docs));
    }),
  );

  router.post(
    '/',
    validate(createBroadcastSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const ownerOid = parseObjectId(req.userId, 'user ID');
      const body = req.body as CreateBroadcastInput;
      const uniqueIds = Array.from(new Set(body.recipientIds))
        .filter((id) => id !== req.userId)
        .map((id) => parseObjectId(id, 'recipient ID'));
      if (uniqueIds.length === 0) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Add at least one recipient other than yourself');
      }
      const doc = await BroadcastList.create({
        ownerId: ownerOid,
        name: body.name,
        recipientIds: uniqueIds,
      });
      const [dto] = await toDTOs([doc]);
      res.status(201).json(dto);
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const ownerOid = parseObjectId(req.userId, 'user ID');
      const listOid = parseObjectId(req.params.id ?? '', 'broadcast ID');
      const resDel = await BroadcastList.deleteOne({ _id: listOid, ownerId: ownerOid }).exec();
      if (resDel.deletedCount === 0) {
        throw new HttpError(404, 'NOT_FOUND', 'Broadcast list not found');
      }
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/send',
    sendBroadcastLimit,
    validate(sendBroadcastSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const actorId = req.userId;
      const ownerOid = parseObjectId(actorId, 'user ID');
      const listOid = parseObjectId(req.params.id ?? '', 'broadcast ID');
      const doc = await BroadcastList.findOne({ _id: listOid, ownerId: ownerOid }).exec();
      if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Broadcast list not found');
      const body = req.body as SendBroadcastInput;

      let sentCount = 0;
      for (const rOid of doc.recipientIds) {
        const recipientId = rOid.toString();
        if (recipientId === actorId) continue;
        if (await areUsersBlocked(actorId, recipientId)) continue;
        try {
          const { conversation } = await conversationService.createDirect(actorId, recipientId);
          const { message, created } = await messageService.create({
            conversationId: conversation.id,
            senderId: actorId,
            clientId: crypto.randomUUID(),
            type: 'text',
            text: body.text,
          });
          if (created) {
            emitter.toConversation(conversation.id, 'message:new', message);
            sentCount += 1;
          }
        } catch {
          // Skip unavailable recipients and keep delivering to remaining broadcast list members.
        }
      }
      doc.updatedAt = new Date();
      await doc.save();
      res.status(200).json({ sentCount });
    }),
  );

  return router;
}
