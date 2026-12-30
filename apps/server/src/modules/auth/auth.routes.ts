import crypto from 'node:crypto';
import {
  googleAuthSchema,
  loginSchema,
  mergeAccountSchema,
  passkeyLoginOptionsSchema,
  passkeyLoginSchema,
  passkeyRegisterSchema,
  registerSchema,
  type GoogleAuthInput,
  type LoginInput,
  type MergeAccountInput,
  type PasskeyLoginInput,
  type PasskeyLoginOptionsInput,
  type PasskeyRegisterInput,
  type RegisterInput,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { requireFeatureEnabled } from '../../lib/resilience.js';
import { validate } from '../../lib/validate.js';
import type { AuthService } from './auth.service.js';

export interface AuthRouterDeps {
  redis: Redis;
  authService: AuthService;
  requireAuth: RequestHandler;
}

export function createAuthRouter({ redis, authService, requireAuth }: AuthRouterDeps): Router {
  const router = Router();
  const registerLimit = rateLimit(redis, 'auth:register', 10, 60);
  const loginLimit = rateLimit(redis, 'auth:login', 10, 60);
  const refreshLimit = rateLimit(redis, 'auth:refresh', 30, 60, { scope: 'ip' });
  const mergeLimit = rateLimit(redis, 'auth:merge', 5, 60, { scope: 'userOrIp' });
  const passkeyRegLimit = rateLimit(redis, 'auth:passkey-reg', 10, 60, { scope: 'userOrIp' });

  router.get('/providers', (_req, res) => {
    res.status(200).json(authService.getProviders());
  });

  router.post(
    '/google',
    loginLimit,
    validate(googleAuthSchema),
    asyncHandler(async (req, res) => {
      const { idToken } = req.body as GoogleAuthInput;
      const result = await authService.googleAuth(res, idToken, req);
      res.status(200).json(result);
    }),
  );

  // Single-use 60s Redis handoff for Android Chrome Custom Tabs 1-tap Google account picker.
  router.post(
    '/google-handoff',
    loginLimit,
    validate(googleAuthSchema),
    asyncHandler(async (req, res) => {
      const { idToken } = req.body as GoogleAuthInput;
      const code = crypto.randomBytes(24).toString('base64url');
      await redis.set(`auth:ghandoff:${code}`, idToken, 'EX', 60);
      res.status(200).json({ code });
    }),
  );

  const googleHandoffConsumeSchema = z.object({
    code: z.string().min(16).max(128),
  });

  router.post(
    '/google-handoff/consume',
    loginLimit,
    validate(googleHandoffConsumeSchema),
    asyncHandler(async (req, res) => {
      const { code } = req.body as { code: string };
      const key = `auth:ghandoff:${code}`;
      const raw = await redis.get(key);
      if (!raw) {
        throw new HttpError(410, 'HANDOFF_EXPIRED', 'Google sign-in code expired or already used.');
      }
      const deleted = await redis.del(key);
      if (deleted === 0) {
        throw new HttpError(410, 'HANDOFF_EXPIRED', 'Google sign-in code expired or already used.');
      }
      res.status(200).json({ idToken: raw });
    }),
  );

  router.post(
    '/link-google',
    requireAuth,
    loginLimit,
    validate(googleAuthSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const { idToken } = req.body as GoogleAuthInput;
      const user = await authService.linkGoogle(req.userId, idToken);
      res.status(200).json({ user });
    }),
  );

  router.post(
    '/merge-account',
    requireAuth,
    mergeLimit,
    validate(mergeAccountSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const result = await authService.mergeAccount(req.userId, req.body as MergeAccountInput);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/register',
    requireFeatureEnabled('signups'),
    registerLimit,
    validate(registerSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.register(res, req.body as RegisterInput, req);
      res.status(201).json(result);
    }),
  );

  router.post(
    '/login',
    loginLimit,
    validate(loginSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.login(res, req.body as LoginInput, req);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/refresh',
    refreshLimit,
    asyncHandler(async (req, res) => {
      const result = await authService.refresh(req, res);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      await authService.logout(req, res);
      res.status(204).send();
    }),
  );

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const result = await authService.getMe(req.userId);
      res.status(200).json(result);
    }),
  );

  router.get(
    '/sessions',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const sessions = await authService.listSessions(req, req.userId);
      res.status(200).json(sessions);
    }),
  );

  router.delete(
    '/sessions/:sessionId',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      await authService.revokeSession(req, res, req.userId, req.params.sessionId ?? '');
      res.status(204).send();
    }),
  );

  router.delete(
    '/sessions',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const revokedCount = await authService.revokeOtherSessions(req, req.userId);
      res.status(200).json({ ok: true, revokedCount });
    }),
  );

  router.post(
    '/passkey/register-options',
    requireAuth,
    passkeyRegLimit,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      res.status(200).json(await authService.createPasskeyRegisterOptions(req.userId));
    }),
  );

  router.post(
    '/passkey/register',
    requireAuth,
    passkeyRegLimit,
    validate(passkeyRegisterSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const user = await authService.registerPasskey(req.userId, req.body as PasskeyRegisterInput);
      res.status(201).json({ user });
    }),
  );

  router.delete(
    '/passkey/:credentialId',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const user = await authService.removePasskey(req.userId, req.params.credentialId ?? '');
      res.status(200).json({ user });
    }),
  );

  router.post(
    '/passkey/login-options',
    loginLimit,
    validate(passkeyLoginOptionsSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as PasskeyLoginOptionsInput;
      res.status(200).json(await authService.createPasskeyLoginOptions(body.identifier));
    }),
  );

  router.post(
    '/passkey/login',
    loginLimit,
    validate(passkeyLoginSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.loginWithPasskey(res, req.body as PasskeyLoginInput, req);
      res.status(200).json(result);
    }),
  );

  return router;
}
