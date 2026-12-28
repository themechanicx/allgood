import type { DeviceSessionDTO, LoginInput, PublicUser, RegisterInput } from '@chat/shared';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { StorageService } from '../../lib/storage.js';
import { User, type UserDocument } from '../users/user.model.js';
import { RefreshToken } from './refreshToken.model.js';
import {
  hashRefreshToken,
  REFRESH_COOKIE_NAME,
  type IssueRefreshOptions,
  type TokenService,
} from './tokens.js';

const BCRYPT_COST = 10;
const dummyPasswordHashPromise = bcrypt.hash('relay-dummy-password-never-matches', BCRYPT_COST);

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
}

export interface AuthService {
  register(res: Response, input: RegisterInput, req?: Request): Promise<AuthSessionResult>;
  login(res: Response, input: LoginInput, req?: Request): Promise<AuthSessionResult>;
  refresh(req: Request, res: Response): Promise<{ accessToken: string }>;
  logout(req: Request, res: Response): Promise<void>;
  getMe(userId: string): Promise<{ user: PublicUser }>;
  listSessions(req: Request, userId: string): Promise<DeviceSessionDTO[]>;
  revokeSession(req: Request, res: Response, userId: string, sessionId: string): Promise<void>;
  revokeOtherSessions(req: Request, userId: string): Promise<number>;
  signAccess(userId: string): string;
  issueRefresh(res: Response, userId: string, options?: IssueRefreshOptions): Promise<string>;
}

export function createAuthService(tokens: TokenService, storage?: StorageService): AuthService {
  async function toPublicWithAvatar(user: UserDocument): Promise<PublicUser> {
    const avatarUrl =
      user.avatarKey && storage ? await storage.getDownloadUrl(user.avatarKey) : null;
    return user.toPublic(avatarUrl);
  }
  async function register(res: Response, input: RegisterInput, req?: Request): Promise<AuthSessionResult> {
    const existing = await User.findOne({ email: input.email }).select({ _id: 1 }).lean();
    if (existing) {
      throw new HttpError(409, 'EMAIL_TAKEN', 'Email is already registered');
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);

    let user: UserDocument;
    try {
      user = await User.create({
        email: input.email,
        passwordHash,
        name: input.name,
        isDemo: false,
        isBot: false,
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new HttpError(409, 'EMAIL_TAKEN', 'Email is already registered');
      }
      throw err;
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });

    return {
      user: user.toPublic(),
      accessToken: tokens.signAccess(userId),
    };
  }

  async function login(res: Response, input: LoginInput, req?: Request): Promise<AuthSessionResult> {
    const user = await User.findOne({ email: input.email });
    if (!user || user.isBot) {
      const dummyHash = await dummyPasswordHashPromise;
      await bcrypt.compare(input.password, dummyHash);
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });

    return {
      user: await toPublicWithAvatar(user),
      accessToken: tokens.signAccess(userId),
    };
  }

  async function refresh(req: Request, res: Response): Promise<{ accessToken: string }> {
    const userId = await tokens.rotateRefresh(req, res);
    const exists = await User.exists({ _id: userId });
    if (!exists) {
      await RefreshToken.deleteMany({ userId });
      tokens.clearRefreshCookie(res);
      throw new HttpError(401, 'UNAUTHORIZED', 'User not found');
    }
    return {
      accessToken: tokens.signAccess(userId),
    };
  }

  async function logout(req: Request, res: Response): Promise<void> {
    await tokens.revokeRefreshByCookie(req, res);
  }

  async function getMe(userId: string): Promise<{ user: PublicUser }> {
    const user = await User.findById(userId);
    if (!user) {
      throw new HttpError(401, 'UNAUTHORIZED', 'User not found');
    }
    return { user: await toPublicWithAvatar(user) };
  }

  function getCurrentRefreshHash(req: Request): string | null {
    const raw: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    return typeof raw === 'string' && raw.length > 0 ? hashRefreshToken(raw) : null;
  }

  async function listSessions(req: Request, userId: string): Promise<DeviceSessionDTO[]> {
    const currentHash = getCurrentRefreshHash(req);
    const docs = await RefreshToken.find({
      userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .sort({ lastUsedAt: -1, createdAt: -1 })
      .lean();
    return docs.map((d) => ({
      id: d._id.toString(),
      deviceLabel: d.deviceLabel || 'Browser session',
      userAgent: d.userAgent || '',
      ipAddress: d.ipAddress ?? null,
      createdAt: d.createdAt.toISOString(),
      lastUsedAt: (d.lastUsedAt ?? d.createdAt).toISOString(),
      current: Boolean(currentHash && d.hash === currentHash),
    }));
  }

  async function revokeSession(
    req: Request,
    res: Response,
    userId: string,
    sessionId: string,
  ): Promise<void> {
    if (!/^[a-fA-F0-9]{24}$/.test(sessionId) || !mongoose.isValidObjectId(sessionId)) {
      throw new HttpError(400, 'INVALID_ID', 'Invalid session ID');
    }
    const currentHash = getCurrentRefreshHash(req);
    const revoked = await RefreshToken.findOneAndUpdate(
      { _id: sessionId, userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    ).lean();
    if (!revoked) {
      throw new HttpError(404, 'NOT_FOUND', 'Session not found');
    }
    if (currentHash && revoked.hash === currentHash) {
      tokens.clearRefreshCookie(res);
    }
  }

  async function revokeOtherSessions(req: Request, userId: string): Promise<number> {
    const currentHash = getCurrentRefreshHash(req);
    const filter: Record<string, unknown> = {
      userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    };
    if (currentHash) {
      filter.hash = { $ne: currentHash };
    }
    const res = await RefreshToken.updateMany(filter, { $set: { revokedAt: new Date() } });
    return res.modifiedCount;
  }

  return {
    register,
    login,
    refresh,
    logout,
    getMe,
    listSessions,
    revokeSession,
    revokeOtherSessions,
    signAccess: tokens.signAccess,
    issueRefresh: tokens.issueRefresh,
  };
}
