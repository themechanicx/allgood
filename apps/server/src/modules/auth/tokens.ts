import crypto from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HttpError } from '../../lib/errors.js';
import { RefreshToken } from './refreshToken.model.js';

export const REFRESH_COOKIE_NAME = 'rt';
export const REFRESH_COOKIE_PATH = '/api/auth';
export const ACCESS_TOKEN_EXPIRES_IN = '15m';
export const REFRESH_TOKEN_EXPIRES_IN = '7d';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface TokenConfig {
  accessSecret: string;
  refreshSecret: string;
  isProd: boolean;
}

export interface IssueRefreshOptions {
  setCookie?: boolean;
  req?: Request;
}

export function parseDeviceLabel(userAgent: string): string {
  const ua = userAgent || '';
  if (!ua) return 'Browser session';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua) && !/Chromium\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : `${browser} session`;
}

function readClientIp(req?: Request): string | null {
  if (!req) return null;
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0]!.trim().slice(0, 64);
  }
  return req.ip ? req.ip.slice(0, 64) : null;
}

export interface TokenService {
  signAccess(userId: string): string;
  verifyAccess(token: string): { sub: string };
  issueRefresh(res: Response, userId: string, options?: IssueRefreshOptions): Promise<string>;
  rotateRefresh(req: Request, res: Response): Promise<string>;
  revokeRefreshByCookie(req: Request, res: Response): Promise<void>;
  clearRefreshCookie(res: Response): void;
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function readTokenPayload(
  token: string,
  secret: string,
  expectedType: 'access' | 'refresh',
): { sub: string } {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    decoded.type !== expectedType ||
    typeof decoded.sub !== 'string' ||
    decoded.sub.length === 0
  ) {
    throw new Error('Invalid token payload');
  }
  return { sub: decoded.sub };
}

export function createTokenService(config: TokenConfig): TokenService {
  const baseCookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    path: REFRESH_COOKIE_PATH,
  };

  function clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, baseCookieOptions);
  }

  function signAccess(userId: string): string {
    return jwt.sign({ sub: userId, type: 'access' }, config.accessSecret, {
      algorithm: 'HS256',
      expiresIn: ACCESS_TOKEN_EXPIRES_IN,
    });
  }

  function verifyAccess(token: string): { sub: string } {
    return readTokenPayload(token, config.accessSecret, 'access');
  }

  async function issueRefresh(
    res: Response,
    userId: string,
    options?: IssueRefreshOptions,
  ): Promise<string> {
    const rawToken = jwt.sign(
      { sub: userId, type: 'refresh', jti: crypto.randomUUID() },
      config.refreshSecret,
      {
        algorithm: 'HS256',
        expiresIn: REFRESH_TOKEN_EXPIRES_IN,
      },
    );

    const hash = hashRefreshToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
    const rawUa = typeof options?.req?.headers['user-agent'] === 'string' ? options.req.headers['user-agent'] : '';
    const userAgent = rawUa.slice(0, 300);

    await RefreshToken.create({
      userId,
      hash,
      deviceLabel: parseDeviceLabel(userAgent),
      userAgent,
      ipAddress: readClientIp(options?.req),
      lastUsedAt: now,
      expiresAt,
      revokedAt: null,
    });

    if (options?.setCookie !== false) {
      res.cookie(REFRESH_COOKIE_NAME, rawToken, {
        ...baseCookieOptions,
        maxAge: REFRESH_TOKEN_TTL_MS,
      });
    }

    return rawToken;
  }

  async function rotateRefresh(req: Request, res: Response): Promise<string> {
    const rawToken: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawToken !== 'string' || rawToken.length === 0) {
      clearRefreshCookie(res);
      throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'Missing refresh token');
    }

    try {
      readTokenPayload(rawToken, config.refreshSecret, 'refresh');
    } catch {
      clearRefreshCookie(res);
      throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
    }

    const hash = hashRefreshToken(rawToken);
    const rotated = await RefreshToken.findOneAndUpdate(
      {
        hash,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );

    if (rotated) {
      const userId = rotated.userId.toString();
      await issueRefresh(res, userId, { req });
      return userId;
    }

    const existing = await RefreshToken.findOne({ hash }).select({ userId: 1, revokedAt: 1 }).lean();
    if (existing && existing.revokedAt != null) {
      await RefreshToken.updateMany(
        { userId: existing.userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      req.log?.warn({ userId: existing.userId.toString() }, 'Refresh token reuse detected');
      clearRefreshCookie(res);
      throw new HttpError(401, 'TOKEN_REUSED', 'Refresh token reuse detected');
    }

    clearRefreshCookie(res);
    throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token');
  }

  async function revokeRefreshByCookie(req: Request, res: Response): Promise<void> {
    const rawToken: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawToken === 'string' && rawToken.length > 0) {
      const hash = hashRefreshToken(rawToken);
      await RefreshToken.updateOne(
        { hash, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
    }
    clearRefreshCookie(res);
  }

  return {
    signAccess,
    verifyAccess,
    issueRefresh,
    rotateRefresh,
    revokeRefreshByCookie,
    clearRefreshCookie,
  };
}
