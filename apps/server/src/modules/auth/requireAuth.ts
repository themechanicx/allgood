import type { RequestHandler } from 'express';
import { HttpError } from '../../lib/errors.js';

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
      req.userId = payload.sub;
      next();
    } catch {
      next(new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired access token'));
    }
  };
}
