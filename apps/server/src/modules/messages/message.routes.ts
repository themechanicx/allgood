import {
  checklistActionSchema,
  createReminderSchema,
  forwardMessageSchema,
  liveLocationUpdateSchema,
  rsvpSchema,
  scheduleMessageSchema,
  vaultCaptureAlertSchema,
  type ChecklistActionInput,
  type CreateReminderInput,
  type ForwardMessageInput,
  type LiveLocationUpdateInput,
  type RsvpInput,
  type ScheduleMessageInput,
  type VaultCaptureAlertInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import type { MessageService } from './message.service.js';

export interface MessageRouterDeps {
  redis?: Redis;
  requireAuth: RequestHandler;
  conversationService: ConversationService;
  messageService: MessageService;
}

function readCursorParam(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new HttpError(400, 'VALIDATION_ERROR', `Invalid ${name} query parameter`);
  }
  return value;
}

export function createMessageRouter({
  redis,
  requireAuth,
  conversationService,
  messageService,
}: MessageRouterDeps): Router {
  const router = Router();
  const forwardLimit = rateLimit(redis, 'msg:forward', 20, 60, { scope: 'userOrIp' });
  const vaultAccessLimit = rateLimit(redis, 'msg:vault-access', 30, 60, { scope: 'userOrIp' });
  const vaultAlertLimit = rateLimit(redis, 'msg:vault-alert', 20, 60, { scope: 'userOrIp' });

  router.get(
    '/:id/messages',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const conversationId = req.params.id ?? '';
      await conversationService.assertMember(conversationId, req.userId);

      const q = readCursorParam(req.query.q, 'q');
      if (q !== undefined && q.trim().length > 0) {
        const messages = await messageService.searchMessages(conversationId, q, req.userId);
        res.status(200).json({ messages, hasMore: false });
        return;
      }

      const before = readCursorParam(req.query.before, 'before');
      const after = readCursorParam(req.query.after, 'after');

      const result = await messageService.listMessages(conversationId, {
        before,
        after,
        viewerUserId: req.userId,
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    '/:id/messages/:messageId/rsvp',
    requireAuth,
    validate(rsvpSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const body = req.body as RsvpInput;
      const message = await messageService.rsvpEvent(
        req.userId,
        conversationId,
        messageId,
        body.status,
        body.withGuest,
      );
      res.status(200).json(message);
    }),
  );

  router.patch(
    '/:id/messages/:messageId/location',
    requireAuth,
    validate(liveLocationUpdateSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const body = req.body as LiveLocationUpdateInput;
      const message = await messageService.updateLiveLocation(req.userId, conversationId, messageId, body);
      res.status(200).json(message);
    }),
  );

  router.post(
    '/:id/messages/:messageId/forward',
    requireAuth,
    forwardLimit,
    validate(forwardMessageSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const sourceConversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(sourceConversationId, req.userId);
      const body = req.body as ForwardMessageInput;
      const messages = await messageService.forwardMessage(
        req.userId,
        sourceConversationId,
        messageId,
        body.targetConversationIds,
      );
      res.status(201).json({ messages });
    }),
  );

  router.delete(
    '/:id/messages/:messageId/for-me',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      await messageService.deleteMessageForMe(req.userId, conversationId, messageId);
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/messages/:messageId/checklist',
    requireAuth,
    validate(checklistActionSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const body = req.body as ChecklistActionInput;
      const message = await messageService.updateChecklist(
        req.userId,
        conversationId,
        messageId,
        body,
      );
      res.status(200).json(message);
    }),
  );

  router.post(
    '/:id/messages/:messageId/view-once',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const result = await messageService.openViewOnce(req.userId, conversationId, messageId);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/:id/messages/:messageId/vault/access',
    requireAuth,
    vaultAccessLimit,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const result = await messageService.openVaultMedia(req.userId, conversationId, messageId);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/:id/messages/:messageId/vault/revoke',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const message = await messageService.revokeVaultMedia(req.userId, conversationId, messageId);
      res.status(200).json(message);
    }),
  );

  router.post(
    '/:id/messages/:messageId/vault/capture-alert',
    requireAuth,
    vaultAlertLimit,
    validate(vaultCaptureAlertSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const body = req.body as VaultCaptureAlertInput;
      const message = await messageService.reportVaultCaptureAttempt(
        req.userId,
        conversationId,
        messageId,
        body.reason,
      );
      res.status(200).json(message);
    }),
  );

  router.post(
    '/:id/messages/:messageId/remind',
    requireAuth,
    validate(createReminderSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const body = req.body as CreateReminderInput;
      const reminder = await messageService.createReminder(
        req.userId,
        conversationId,
        messageId,
        body,
      );
      res.status(201).json(reminder);
    }),
  );

  router.post(
    '/:id/messages/:messageId/star',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      await messageService.setStarred(req.userId, conversationId, messageId, true);
      res.status(200).json({ ok: true, starred: true });
    }),
  );

  router.delete(
    '/:id/messages/:messageId/star',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const messageId = req.params.messageId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      await messageService.setStarred(req.userId, conversationId, messageId, false);
      res.status(200).json({ ok: true, starred: false });
    }),
  );

  router.get(
    '/:id/scheduled',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const items = await messageService.listScheduled(req.userId, conversationId);
      res.status(200).json(items);
    }),
  );

  router.post(
    '/:id/scheduled',
    requireAuth,
    validate(scheduleMessageSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      const item = await messageService.createScheduled(
        req.userId,
        conversationId,
        req.body as ScheduleMessageInput,
      );
      res.status(201).json(item);
    }),
  );

  router.delete(
    '/:id/scheduled/:schedId',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const conversationId = req.params.id ?? '';
      const schedId = req.params.schedId ?? '';
      await conversationService.assertMember(conversationId, req.userId);
      await messageService.cancelScheduled(req.userId, conversationId, schedId);
      res.status(204).send();
    }),
  );

  return router;
}
