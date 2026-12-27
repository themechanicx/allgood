import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import type { MessageService } from './message.service.js';

export interface MessageRouterDeps {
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
  requireAuth,
  conversationService,
  messageService,
}: MessageRouterDeps): Router {
  const router = Router();

  router.get(
    '/:id/messages',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const conversationId = req.params.id ?? '';
      const before = readCursorParam(req.query.before, 'before');
      const after = readCursorParam(req.query.after, 'after');

      await conversationService.assertMember(conversationId, req.userId);
      const result = await messageService.listMessages(conversationId, { before, after });
      res.status(200).json(result);
    }),
  );

  return router;
}
