import type { RequestHandler } from 'express';
import { HttpError } from '../../lib/errors.js';

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export function createAttachOptionalUserId(
  verifyAccess: (token: string) => { sub: string },
): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const token = header.slice('Bearer '.length).trim();
      if (token) {
        try {
          const payload = verifyAccess(token);
          if (OBJECT_ID_RE.test(payload.sub)) {
            req.rateLimitUserId = payload.sub;
          }
        } catch {
          // Ignore invalid/expired tokens here; requireAuth rejects protected routes.
        }
      }
    }
    next();
  };
}

export function createRequireAuth(
  verifyAccess: (token: string) => { sub: string },
): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      next(new HttpError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next(new HttpError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    try {
      const payload = verifyAccess(token);
      if (!OBJECT_ID_RE.test(payload.sub)) {
        next(new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired access token'));
        return;
      }
      req.userId = payload.sub;
      next();
    } catch {
      next(new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired access token'));
    }
  };
}
