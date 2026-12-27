import {
  createRoomSchema,
  joinRoomSchema,
  type CreateRoomInput,
  type JoinRoomInput,
} from '@chat/shared';
import { Router, type Request } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { consumeRateLimit, rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';
import type { TokenService } from '../auth/tokens.js';
import type { RoomService } from './room.service.js';

export interface RoomRouterDeps {
  redis: Redis;
  tokens: TokenService;
  roomService: RoomService;
}

function tryReadUserId(req: Request, tokens: TokenService): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  try {
    return tokens.verifyAccess(auth.slice(7).trim()).sub;
  } catch {
    return undefined;
  }
}

export function createRoomRouter({ redis, tokens, roomService }: RoomRouterDeps): Router {
  const router = Router();
  const createLimit = rateLimit(redis, 'room:create', 10, 3600);
  const joinLimit = rateLimit(redis, 'room:join', 20, 900);
  const infoLimit = rateLimit(redis, 'room:info', 60, 60);

  router.post(
    '/',
    createLimit,
    validate(createRoomSchema),
    asyncHandler(async (req, res) => {
      const actorId = tryReadUserId(req, tokens);
      const result = await roomService.createRoom(res, req.body as CreateRoomInput, actorId);
      res.status(201).json(result);
    }),
  );

  router.get(
    '/:code',
    infoLimit,
    asyncHandler(async (req, res) => {
      const info = await roomService.getRoomInfo(req.params.code ?? '');
      res.status(200).json(info);
    }),
  );

  router.post(
    '/:code/join',
    joinLimit,
    validate(joinRoomSchema),
    asyncHandler(async (req, res) => {
      const normalizedCode = (req.params.code ?? '').trim().toLowerCase();
      const lockout = await redis.get(`rl:room:lock:${normalizedCode}`);
      if (lockout && Number.parseInt(lockout, 10) >= 10) {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many failed passcode attempts for this room');
      }
      const actorId = tryReadUserId(req, tokens);
      const result = await roomService.joinRoom(
        res,
        normalizedCode,
        req.body as JoinRoomInput,
        actorId,
        async (roomCode) => {
          await consumeRateLimit(redis, `rl:room:lock:${roomCode}`, 10, 900);
        },
      );
      res.status(200).json(result);
    }),
  );

  return router;
}
