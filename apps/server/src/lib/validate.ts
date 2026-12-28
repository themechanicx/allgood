import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { HttpError } from './errors.js';

export type ValidationTarget = 'body' | 'query' | 'params';

export function validate<T extends ZodTypeAny>(
  schema: T,
  target: ValidationTarget = 'body',
): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[target]);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const message = firstIssue?.message || 'Validation failed';
      next(new HttpError(400, 'VALIDATION_ERROR', message, parsed.error.issues));
      return;
    }

    req[target] = parsed.data;
    next();
  };
}
