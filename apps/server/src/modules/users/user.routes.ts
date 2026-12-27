import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import type { PresenceService } from '../../realtime/types.js';
import { parseObjectId } from '../messages/message.service.js';
import { User } from './user.model.js';

export interface UserRouterDeps {
  requireAuth: RequestHandler;
  presence: PresenceService;
}

const SEARCH_LIMIT = 20;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createUserRouter({ requireAuth, presence }: UserRouterDeps): Router {
  const router = Router();

  router.get(
    '/search',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const actorOid = parseObjectId(req.userId, 'user ID');

      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!rawQ) {
        res.status(200).json([]);
        return;
      }

      const escaped = escapeRegExp(rawQ);
      const exactEmail = rawQ.toLowerCase();

      const users = await User.find({
        _id: { $ne: actorOid },
        isDemo: false,
        isBot: false,
        $or: [{ email: exactEmail }, { name: { $regex: `^${escaped}`, $options: 'i' } }],
      })
        .limit(SEARCH_LIMIT)
        .exec();

      const onlineMap = await presence.isOnline(users.map((u) => u._id.toString()));
      const result = users.map((u) => ({
        ...u.toPublic(),
        online: Boolean(onlineMap[u._id.toString()]),
      }));

      res.status(200).json(result);
    }),
  );

  return router;
}
