import {
  botCallbackSchema,
  botSendMessageSchema,
  createBotSchema,
  updateBotSchema,
  type CreateBotInput,
  type InlineButtonDTO,
  type UpdateBotInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import type { BotService } from './bot.service.js';

export function createBotManagementRouter({
  requireAuth,
  botService,
}: {
  requireAuth: RequestHandler;
  botService: BotService;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await botService.listMine(req.userId));
    }),
  );

  router.get(
    '/marketplace',
    asyncHandler(async (_req, res) => {
      res.status(200).json(await botService.listMarketplace());
    }),
  );

  router.post(
    '/',
    validate(createBotSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(201).json(await botService.create(req.userId, req.body as CreateBotInput));
    }),
  );

  router.post(
    '/callback',
    validate(botCallbackSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const body = req.body as { conversationId: string; messageId: string; callbackData: string };
      res.status(200).json(
        await botService.handleCallback(req.userId, body.conversationId, body.messageId, body.callbackData),
      );
    }),
  );

  router.patch(
    '/:id',
    validate(updateBotSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await botService.update(req.userId, req.params.id ?? '', req.body as UpdateBotInput));
    }),
  );

  router.post(
    '/:id/rotate-token',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await botService.rotateToken(req.userId, req.params.id ?? ''));
    }),
  );

  router.post(
    '/:id/start',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await botService.startChat(req.userId, req.params.id ?? ''));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      await botService.remove(req.userId, req.params.id ?? '');
      res.status(204).send();
    }),
  );

  return router;
}

export function createExternalBotApiRouter({
  redis,
  botService,
}: {
  redis: Redis;
  botService: BotService;
}): Router {
  const router = Router();
  const rl = rateLimit(redis, 'bot_api', 60, 60);
  router.use(rl);

  function extractToken(header: string | undefined): string {
    if (!header) return '';
    const m = /^Bot\s+(\S+)$/i.exec(header.trim());
    return m?.[1] ?? '';
  }

  router.get(
    '/getMe',
    asyncHandler(async (req, res) => {
      const bot = await botService.authenticateBotToken(extractToken(req.headers.authorization));
      res.status(200).json(bot.toDTO());
    }),
  );

  router.get(
    '/getUpdates',
    asyncHandler(async (req, res) => {
      const bot = await botService.authenticateBotToken(extractToken(req.headers.authorization));
      const offset = Number(req.query.offset ?? 0) || 0;
      const limit = Number(req.query.limit ?? 20) || 20;
      res.status(200).json(await botService.getUpdates(bot, offset, limit));
    }),
  );

  router.post(
    '/sendMessage',
    validate(botSendMessageSchema),
    asyncHandler(async (req, res) => {
      const bot = await botService.authenticateBotToken(extractToken(req.headers.authorization));
      const body = req.body as {
        conversationId: string;
        text: string;
        inlineButtons?: InlineButtonDTO[][];
      };
      const message = await botService.sendBotMessage(bot, body);
      res.status(201).json(message);
    }),
  );

  return router;
}
