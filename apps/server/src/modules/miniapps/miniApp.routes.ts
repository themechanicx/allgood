import crypto from 'node:crypto';
import { createMiniAppSchema, miniAppLaunchSchema, type CreateMiniAppInput } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';
import { parseObjectId } from '../messages/message.service.js';
import { User } from '../users/user.model.js';
import { MiniApp } from './miniApp.model.js';

const BUILT_IN_APPS = [
  {
    slug: 'split-bill',
    name: 'Bill Split',
    description: 'Split group expenses quickly in a sandboxed Mini App.',
    url: '/mini-apps/split-bill.html',
    permissions: ['theme'],
    isBuiltIn: true,
  },
  {
    slug: 'focus-timer',
    name: 'Focus Timer',
    description: 'Lightweight Pomodoro timer that runs safely inside allgood?.',
    url: '/mini-apps/focus-timer.html',
    permissions: ['theme'],
    isBuiltIn: true,
  },
];

const verifyLaunchSchema = z.object({
  appId: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().optional(),
  theme: z.string().min(1),
  exp: z.number().int(),
  sig: z.string().min(1),
});

export function createMiniAppRouter({
  requireAuth,
  signingSecret,
}: {
  requireAuth: RequestHandler;
  signingSecret: string;
}): Router {
  const router = Router();
  const launchKey = crypto.createHash('sha256').update(`relay-miniapp:${signingSecret}`).digest();

  function signPayload(p: { appId: string; userId: string; name?: string; theme: string; exp: number }) {
    const canonical = `${p.appId}\n${p.userId}\n${p.name ?? ''}\n${p.theme}\n${p.exp}`;
    return crypto.createHmac('sha256', launchKey).update(canonical).digest('base64url');
  }

  async function ensureBuiltIns() {
    for (const item of BUILT_IN_APPS) {
      await MiniApp.updateOne(
        { slug: item.slug },
        { $set: { url: item.url }, $setOnInsert: { slug: item.slug, name: item.name, description: item.description, permissions: item.permissions, isBuiltIn: item.isBuiltIn } },
        { upsert: true },
      ).exec();
    }
  }

  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      await ensureBuiltIns();
      const apps = await MiniApp.find().sort({ isBuiltIn: -1, launchesCount: -1, createdAt: -1 }).limit(50).exec();
      res.status(200).json(apps.map((a) => a.toDTO()));
    }),
  );

  router.post(
    '/',
    validate(createMiniAppSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const input = req.body as CreateMiniAppInput;
      const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}-${crypto.randomBytes(3).toString('hex')}`;
      const doc = await MiniApp.create({
        slug,
        ownerId: parseObjectId(req.userId, 'user ID'),
        name: input.name,
        description: input.description,
        url: input.url,
        permissions: input.permissions,
        isBuiltIn: false,
      });
      res.status(201).json(doc.toDTO());
    }),
  );

  router.post(
    '/:id/launch',
    validate(miniAppLaunchSchema),
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const app = await MiniApp.findByIdAndUpdate(
        parseObjectId(req.params.id ?? '', 'mini app ID'),
        { $inc: { launchesCount: 1 } },
        { new: true },
      ).exec();
      if (!app) throw new HttpError(404, 'NOT_FOUND', 'Mini App not found');

      const { theme } = req.body as { theme: 'light' | 'dark' };
      const user = app.permissions.includes('profile')
        ? await User.findById(req.userId, { name: 1 }).lean()
        : null;
      const exp = Math.floor(Date.now() / 1000) + 300;
      const unsigned = {
        appId: app._id.toString(),
        userId: req.userId,
        ...(user?.name ? { name: user.name } : {}),
        theme,
        exp,
      };
      const sig = signPayload(unsigned);
      const sep = app.url.includes('#') ? '&' : '#';
      const qs = new URLSearchParams({
        appId: unsigned.appId,
        theme,
        exp: String(exp),
        sig,
      }).toString();
      res.status(200).json({
        app: app.toDTO(),
        launchUrl: `${app.url}${sep}${qs}`,
        payload: { ...unsigned, sig },
      });
    }),
  );

  router.post(
    '/verify-launch',
    validate(verifyLaunchSchema),
    asyncHandler(async (req, res) => {
      const p = req.body as z.infer<typeof verifyLaunchSchema>;
      if (p.exp < Math.floor(Date.now() / 1000)) {
        res.status(200).json({ valid: false, reason: 'expired' });
        return;
      }
      const expected = signPayload(p);
      const a = Buffer.from(expected);
      const b = Buffer.from(p.sig);
      const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
      res.status(200).json({ valid });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const app = await MiniApp.findById(parseObjectId(req.params.id ?? '', 'mini app ID')).exec();
      if (!app) throw new HttpError(404, 'NOT_FOUND', 'Mini App not found');
      if (app.isBuiltIn || app.ownerId?.toString() !== req.userId) {
        throw new HttpError(403, 'FORBIDDEN', 'Only the owner can delete this Mini App');
      }
      await MiniApp.deleteOne({ _id: app._id }).exec();
      res.status(204).send();
    }),
  );

  return router;
}
