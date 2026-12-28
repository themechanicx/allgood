import {
  addMembersSchema,
  conversationMetaSchema,
  createDirectSchema,
  createGroupSchema,
  groupSettingsSchema,
  markUnreadSchema,
  pinMessageSchema,
  updateGroupSchema,
  type AddMembersInput,
  type ConversationMetaInput,
  type CreateDirectInput,
  type CreateGroupInput,
  type GroupSettingsInput,
  type MarkUnreadInput,
  type PinMessageInput,
  type UpdateGroupInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import type { ConversationService } from './conversation.service.js';

export interface ConversationRouterDeps {
  requireAuth: RequestHandler;
  conversationService: ConversationService;
}

function getActorId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return userId;
}

export function createConversationRouter({
  requireAuth,
  conversationService,
}: ConversationRouterDeps): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const conversations = await conversationService.listForUser(getActorId(req.userId));
      res.status(200).json(conversations);
    }),
  );

  router.post(
    '/direct',
    validate(createDirectSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as CreateDirectInput;
      const { conversation, created } = await conversationService.createDirect(
        getActorId(req.userId),
        body.userId,
      );
      res.status(created ? 201 : 200).json(conversation);
    }),
  );

  router.post(
    '/secret',
    validate(createDirectSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as CreateDirectInput;
      const { conversation, created } = await conversationService.createDirect(
        getActorId(req.userId),
        body.userId,
        { isSecretChat: true },
      );
      res.status(created ? 201 : 200).json(conversation);
    }),
  );

  router.post(
    '/group',
    validate(createGroupSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as CreateGroupInput;
      const conversation = await conversationService.createGroup(getActorId(req.userId), body);
      res.status(201).json(conversation);
    }),
  );

  router.patch(
    '/:id',
    validate(updateGroupSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as UpdateGroupInput;
      const conversation = await conversationService.updateGroup(
        getActorId(req.userId),
        req.params.id ?? '',
        body,
      );
      res.status(200).json(conversation);
    }),
  );

  router.post(
    '/join/:inviteCode',
    asyncHandler(async (req, res) => {
      const result = await conversationService.joinByInviteCode(
        getActorId(req.userId),
        req.params.inviteCode ?? '',
      );
      res.status(200).json(result);
    }),
  );

  router.patch(
    '/:id/settings',
    validate(groupSettingsSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as GroupSettingsInput;
      const conversation = await conversationService.updateSettings(
        getActorId(req.userId),
        req.params.id ?? '',
        body,
      );
      res.status(200).json(conversation);
    }),
  );

  router.post(
    '/:id/approve/:userId',
    asyncHandler(async (req, res) => {
      const conversation = await conversationService.approvePendingMember(
        getActorId(req.userId),
        req.params.id ?? '',
        req.params.userId ?? '',
      );
      res.status(200).json(conversation);
    }),
  );

  router.delete(
    '/:id/approve/:userId',
    asyncHandler(async (req, res) => {
      const conversation = await conversationService.rejectPendingMember(
        getActorId(req.userId),
        req.params.id ?? '',
        req.params.userId ?? '',
      );
      res.status(200).json(conversation);
    }),
  );

  router.patch(
    '/:id/pin',
    validate(pinMessageSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as PinMessageInput;
      const conversation = await conversationService.pinMessage(
        getActorId(req.userId),
        req.params.id ?? '',
        body.messageId,
      );
      res.status(200).json(conversation);
    }),
  );

  router.patch(
    '/:id/unread',
    validate(markUnreadSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as MarkUnreadInput;
      const conversation = await conversationService.setMarkedUnread(
        getActorId(req.userId),
        req.params.id ?? '',
        body.unread,
      );
      res.status(200).json(conversation);
    }),
  );

  router.patch(
    '/:id/meta',
    validate(conversationMetaSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as ConversationMetaInput;
      const conversation = await conversationService.updateMemberMeta(
        getActorId(req.userId),
        req.params.id ?? '',
        body,
      );
      res.status(200).json(conversation);
    }),
  );

  router.post(
    '/:id/clear',
    asyncHandler(async (req, res) => {
      const conversation = await conversationService.clearChat(
        getActorId(req.userId),
        req.params.id ?? '',
      );
      res.status(200).json(conversation);
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      await conversationService.deleteChat(getActorId(req.userId), req.params.id ?? '');
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/members',
    validate(addMembersSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as AddMembersInput;
      const conversation = await conversationService.addMembers(
        getActorId(req.userId),
        req.params.id ?? '',
        body.userIds,
      );
      res.status(200).json(conversation);
    }),
  );

  router.delete(
    '/:id/members/:userId',
    asyncHandler(async (req, res) => {
      const conversation = await conversationService.removeMember(
        getActorId(req.userId),
        req.params.id ?? '',
        req.params.userId ?? '',
      );
      if (conversation === null) {
        res.status(204).send();
        return;
      }
      res.status(200).json(conversation);
    }),
  );

  router.post(
    '/:id/admins/:userId',
    asyncHandler(async (req, res) => {
      const conversation = await conversationService.promoteAdmin(
        getActorId(req.userId),
        req.params.id ?? '',
        req.params.userId ?? '',
      );
      res.status(200).json(conversation);
    }),
  );

  return router;
}
