import type { NextFunction, Request, RequestHandler, Response } from 'express';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

export class HttpError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function createErrorHandler(isProd: boolean) {
  return function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
    if (err instanceof HttpError) {
      res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
      return;
    }

    const errRecord =
      typeof err === 'object' && err !== null ? (err as { status?: unknown; type?: unknown }) : null;

    if (errRecord?.status === 413 || errRecord?.type === 'entity.too.large') {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body too large',
        },
      });
      return;
    }

    if (err instanceof SyntaxError && errRecord?.status === 400) {
      res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body',
        },
      });
      return;
    }

    req.log?.error({ err }, 'Unhandled error');

    const exposeDetail =
      !isProd && (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test');
    const message =
      exposeDetail && err instanceof Error ? err.message : 'Internal server error';

    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    });
  };
}

export const errorHandler = createErrorHandler(process.env.NODE_ENV === 'production');
