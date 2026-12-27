import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import type { CallService } from './call.service.js';
import type { IceService } from './ice.service.js';

export interface CallRouterDeps {
  requireAuth: RequestHandler;
  iceService: IceService;
  callService: CallService;
  conversationService: ConversationService;
}

export function createCallRouter({
  requireAuth,
  iceService,
  callService,
  conversationService,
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
