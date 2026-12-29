import crypto from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  normalizePhone,
  type AuthProvidersDTO,
  type DeviceSessionDTO,
  type LoginInput,
  type MergeAccountInput,
  type MergeAccountResultDTO,
  type PasskeyLoginInput,
  type PasskeyRegisterInput,
  type PublicUser,
  type RegisterInput,
} from '@chat/shared';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { StorageService } from '../../lib/storage.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import { PhoneInvite } from '../users/phoneInvite.model.js';
import { User, type UserDocument } from '../users/user.model.js';
import { mergeUserAccounts } from './accountMerge.service.js';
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

export interface AuthServiceOptions {
  googleClientId?: string;
  conversationService?: ConversationService;
  emitter?: RealtimeEmitter;
  fetchFn?: typeof fetch;
  redis?: Redis;
}

export interface AuthService {
  register(res: Response, input: RegisterInput, req?: Request): Promise<AuthSessionResult>;
  login(res: Response, input: LoginInput, req?: Request): Promise<AuthSessionResult>;
  googleAuth(res: Response, idToken: string, req?: Request): Promise<AuthSessionResult>;
  linkGoogle(userId: string, idToken: string): Promise<PublicUser>;
  mergeAccount(targetUserId: string, input: MergeAccountInput): Promise<MergeAccountResultDTO>;
  getProviders(): AuthProvidersDTO;
  refresh(req: Request, res: Response): Promise<{ accessToken: string }>;
  logout(req: Request, res: Response): Promise<void>;
  getMe(userId: string): Promise<{ user: PublicUser }>;
  listSessions(req: Request, userId: string): Promise<DeviceSessionDTO[]>;
  revokeSession(req: Request, res: Response, userId: string, sessionId: string): Promise<void>;
  revokeOtherSessions(req: Request, userId: string): Promise<number>;
  createPasskeyRegisterOptions(userId: string): Promise<{ challengeId: string; challenge: string; userId: string; userName: string }>;
  registerPasskey(userId: string, input: PasskeyRegisterInput): Promise<PublicUser>;
  removePasskey(userId: string, credentialId: string): Promise<PublicUser>;
  createPasskeyLoginOptions(identifier: string): Promise<{ challengeId: string; challenge: string; allowCredentials: string[] }>;
  loginWithPasskey(res: Response, input: PasskeyLoginInput, req?: Request): Promise<AuthSessionResult>;
  signAccess(userId: string): string;
  issueRefresh(res: Response, userId: string, options?: IssueRefreshOptions): Promise<string>;
}

function makePhonePlaceholderEmail(phone: string): string {
  return `p_${phone.replace(/^\+/, '')}@phone.relay.local`;
}

export function createAuthService(
  tokens: TokenService,
  storage?: StorageService,
  options: AuthServiceOptions = {},
): AuthService {
  const googleClientId = (options.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim();
  const fetchFn = options.fetchFn ?? fetch;

  async function toPublicWithAvatar(user: UserDocument): Promise<PublicUser> {
    const avatarUrl =
      user.avatarKey && storage ? await storage.getDownloadUrl(user.avatarKey) : null;
    return user.toPublic(avatarUrl);
  }

  async function acceptPendingPhoneInvites(newUser: UserDocument): Promise<void> {
    if (!newUser.phone) return;
    const invites = await PhoneInvite.find({ phone: newUser.phone, status: 'pending' }).exec();
    if (invites.length === 0) return;

    const now = new Date();
    const newUserId = newUser._id.toString();
    for (const inv of invites) {
      inv.status = 'accepted';
      inv.acceptedUserId = newUser._id;
      inv.acceptedAt = now;
      await inv.save();

      const inviterId = inv.inviterId.toString();
      if (inviterId === newUserId) continue;
      await Promise.all([
        User.updateOne({ _id: inv.inviterId }, { $addToSet: { contactUserIds: newUser._id } }),
        User.updateOne({ _id: newUser._id }, { $addToSet: { contactUserIds: inv.inviterId } }),
      ]);
      if (options.conversationService) {
        await options.conversationService.createDirect(inviterId, newUserId).catch(() => undefined);
      }
    }
  }

  function getProviders(): AuthProvidersDTO {
    return {
      google: {
        enabled: googleClientId.length > 0,
        clientId: googleClientId.length > 0 ? googleClientId : null,
      },
    };
  }

  async function register(res: Response, input: RegisterInput, req?: Request): Promise<AuthSessionResult> {
    const resolvedPhone = input.phone || undefined;
    const resolvedEmail = input.email || (resolvedPhone ? makePhonePlaceholderEmail(resolvedPhone) : undefined);
    if (!resolvedEmail) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Provide a phone number or email address');
    }

    const existingEmail = await User.findOne({ email: resolvedEmail }).select({ _id: 1 }).lean();
    if (existingEmail) {
      throw new HttpError(
        409,
        resolvedEmail.endsWith('@phone.relay.local') ? 'PHONE_TAKEN' : 'EMAIL_TAKEN',
        resolvedEmail.endsWith('@phone.relay.local')
          ? 'Phone number is already registered'
          : 'Email is already registered',
      );
    }

    if (resolvedPhone) {
      const existingPhone = await User.findOne({ phone: resolvedPhone }).select({ _id: 1 }).lean();
      if (existingPhone) {
        throw new HttpError(409, 'PHONE_TAKEN', 'Phone number is already registered');
      }
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);

    let user: UserDocument;
    try {
      user = await User.create({
        email: resolvedEmail,
        ...(resolvedPhone ? { phone: resolvedPhone } : {}),
        passwordHash,
        name: input.name,
        isDemo: false,
        isBot: false,
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        const msg = String((err as { message?: string }).message ?? '');
        if (msg.includes('phone')) {
          throw new HttpError(409, 'PHONE_TAKEN', 'Phone number is already registered');
        }
        throw new HttpError(409, 'EMAIL_TAKEN', 'Email is already registered');
      }
      throw err;
    }

    await acceptPendingPhoneInvites(user).catch(() => undefined);

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });

    return {
      user: user.toPublic(),
      accessToken: tokens.signAccess(userId),
    };
  }

  async function login(res: Response, input: LoginInput, req?: Request): Promise<AuthSessionResult> {
    let user: UserDocument | null = null;
    if (input.phone) {
      user = await User.findOne({ phone: input.phone });
    } else if (input.email) {
      user = await User.findOne({ email: input.email });
    } else if (input.identifier) {
      const trimmed = input.identifier.trim();
      if (trimmed.includes('@')) {
        user = await User.findOne({ email: trimmed.toLowerCase() });
      } else {
        const normPhone = normalizePhone(trimmed);
        if (normPhone) {
          user = await User.findOne({ phone: normPhone });
        }
        if (!user) {
          user = await User.findOne({ username: trimmed.replace(/^@/, '').toLowerCase() });
        }
      }
    }

    if (!user || user.isBot) {
      const dummyHash = await dummyPasswordHashPromise;
      await bcrypt.compare(input.password, dummyHash);
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.twoStepPinHash) {
      if (!input.twoStepPin) {
        throw new HttpError(403, 'TWO_STEP_REQUIRED', 'Enter your 6-digit two-step verification PIN');
      }
      const pinOk = await bcrypt.compare(input.twoStepPin, user.twoStepPinHash);
      if (!pinOk) {
        throw new HttpError(401, 'INVALID_TWO_STEP_PIN', 'Incorrect two-step verification PIN');
      }
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });

    return {
      user: await toPublicWithAvatar(user),
      accessToken: tokens.signAccess(userId),
    };
  }

  async function verifyGoogleIdToken(idToken: string): Promise<{
    sub: string;
    email: string;
    name?: string;
  }> {
    if (!googleClientId) {
      throw new HttpError(
        503,
        'GOOGLE_AUTH_NOT_CONFIGURED',
        'Google Sign-In is not configured on the server yet. Set GOOGLE_CLIENT_ID to enable it.',
      );
    }

    let payload: {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
    };
    try {
      const verifyRes = await fetchFn(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (!verifyRes.ok) {
        throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google token verification failed');
      }
      payload = (await verifyRes.json()) as typeof payload;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(502, 'GOOGLE_VERIFY_ERROR', 'Unable to verify Google account right now');
    }

    const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!payload.sub || !payload.email || !emailVerified || payload.aud !== googleClientId) {
      throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google token is invalid or unverified');
    }

    return {
      sub: payload.sub,
      email: payload.email.trim().toLowerCase(),
      name: payload.name,
    };
  }

  async function findUserByIdentifier(identifier: string): Promise<UserDocument | null> {
    const trimmed = identifier.trim();
    if (trimmed.includes('@')) {
      return User.findOne({ email: trimmed.toLowerCase() });
    }
    const normPhone = normalizePhone(trimmed);
    if (normPhone) {
      const byPhone = await User.findOne({ phone: normPhone });
      if (byPhone) return byPhone;
    }
    return User.findOne({ username: trimmed.replace(/^@/, '').toLowerCase() });
  }

  async function googleAuth(res: Response, idToken: string, req?: Request): Promise<AuthSessionResult> {
    const payload = await verifyGoogleIdToken(idToken);
    const normalizedEmail = payload.email;
    let user = await User.findOne({ $or: [{ googleId: payload.sub }, { email: normalizedEmail }] });

    if (user) {
      if (user.isBot || user.isDemo || user.isGuest) {
        throw new HttpError(403, 'FORBIDDEN', 'This account cannot use Google Sign-In');
      }
      if (!user.googleId) {
        user.googleId = payload.sub;
        await user.save();
      }
    } else {
      const randomPassword = crypto.randomBytes(32).toString('hex');
      const passwordHash = await bcrypt.hash(randomPassword, BCRYPT_COST);
      const displayName = (payload.name?.trim() || normalizedEmail.split('@')[0] || 'Relay User').slice(0, 50);
      user = await User.create({
        email: normalizedEmail,
        googleId: payload.sub,
        passwordHash,
        name: displayName,
        isDemo: false,
        isBot: false,
      });
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });

    return {
      user: await toPublicWithAvatar(user),
      accessToken: tokens.signAccess(userId),
    };
  }

  async function linkGoogle(userId: string, idToken: string): Promise<PublicUser> {
    const payload = await verifyGoogleIdToken(idToken);
    const user = await User.findById(userId).exec();
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');
    if (user.isBot || user.isDemo || user.isGuest) {
      throw new HttpError(403, 'FORBIDDEN', 'This account cannot link Google Sign-In');
    }

    const clash = await User.exists({
      _id: { $ne: user._id },
      $or: [{ googleId: payload.sub }, { email: payload.email }],
    });
    if (clash) {
      throw new HttpError(
        409,
        'ACCOUNT_EXISTS',
        'That Google account already belongs to another Relay account. Use "Merge duplicate account" in Settings to combine them.',
      );
    }

    user.googleId = payload.sub;
    if (user.email.endsWith('@phone.relay.local')) {
      user.email = payload.email;
    }
    await user.save();
    return toPublicWithAvatar(user);
  }

  async function mergeAccount(
    targetUserId: string,
    input: MergeAccountInput,
  ): Promise<MergeAccountResultDTO> {
    let source: UserDocument | null = null;

    if (input.googleIdToken) {
      const payload = await verifyGoogleIdToken(input.googleIdToken);
      source = await User.findOne({ $or: [{ googleId: payload.sub }, { email: payload.email }] }).exec();
      if (!source) {
        throw new HttpError(404, 'NOT_FOUND', 'No Relay account found for that Google login');
      }
    } else if (input.identifier && input.password) {
      source = await findUserByIdentifier(input.identifier);
      if (!source || source.isBot) {
        const dummyHash = await dummyPasswordHashPromise;
        await bcrypt.compare(input.password, dummyHash);
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password for the other account');
      }
      const valid = await bcrypt.compare(input.password, source.passwordHash);
      if (!valid) {
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password for the other account');
      }
    } else {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Provide credentials or Google sign-in for the duplicate account');
    }

    return mergeUserAccounts({
      targetUserId,
      sourceUserId: source._id.toString(),
      conversationService: options.conversationService,
      emitter: options.emitter,
      storage,
    });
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

  function toB64Url(buf: Buffer): string {
    return buf.toString('base64url');
  }

  function fromB64Url(str: string): Buffer {
    return Buffer.from(str, 'base64url');
  }

  async function createPasskeyRegisterOptions(userId: string) {
    if (!options.redis) throw new HttpError(503, 'PASSKEYS_UNAVAILABLE', 'Passkey store unavailable');
    const user = await User.findById(userId).exec();
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');
    const challengeId = crypto.randomUUID();
    const challenge = toB64Url(crypto.randomBytes(32));
    await options.redis.set(
      `passkey:reg:${challengeId}`,
      JSON.stringify({ userId, challenge }),
      'EX',
      120,
    );
    return {
      challengeId,
      challenge,
      userId,
      userName: user.email && !user.email.endsWith('@phone.relay.local') ? user.email : user.name,
    };
  }

  async function registerPasskey(userId: string, input: PasskeyRegisterInput): Promise<PublicUser> {
    if (!options.redis) throw new HttpError(503, 'PASSKEYS_UNAVAILABLE', 'Passkey store unavailable');
    const key = `passkey:reg:${input.challengeId}`;
    const raw = await options.redis.get(key);
    await options.redis.del(key);
    if (!raw) throw new HttpError(400, 'INVALID_CHALLENGE', 'Passkey challenge expired');
    const stored = JSON.parse(raw) as { userId: string; challenge: string };
    if (stored.userId !== userId) {
      throw new HttpError(403, 'FORBIDDEN', 'Passkey challenge mismatch');
    }
    try {
      crypto.createPublicKey({
        key: Buffer.from(input.publicKeySpki, 'base64'),
        format: 'der',
        type: 'spki',
      });
    } catch {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid passkey public key format');
    }
    const user = await User.findById(userId).exec();
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');
    const exists = (user.passkeys ?? []).some((p) => p.credentialId === input.credentialId);
    if (!exists) {
      user.passkeys = [
        ...(user.passkeys ?? []),
        {
          credentialId: input.credentialId,
          publicKeySpki: input.publicKeySpki,
          counter: 0,
          label: input.label || 'Passkey',
          createdAt: new Date(),
        },
      ];
      await user.save();
    }
    return toPublicWithAvatar(user);
  }

  async function removePasskey(userId: string, credentialId: string): Promise<PublicUser> {
    const user = await User.findById(userId).exec();
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');
    user.passkeys = (user.passkeys ?? []).filter((p) => p.credentialId !== credentialId);
    await user.save();
    return toPublicWithAvatar(user);
  }

  async function createPasskeyLoginOptions(identifier: string) {
    if (!options.redis) throw new HttpError(503, 'PASSKEYS_UNAVAILABLE', 'Passkey store unavailable');
    const user = await findUserByIdentifier(identifier);
    if (!user || user.isBot || (user.passkeys ?? []).length === 0) {
      throw new HttpError(404, 'PASSKEY_NOT_FOUND', 'No passkey registered for this account');
    }
    const challengeId = crypto.randomUUID();
    const challenge = toB64Url(crypto.randomBytes(32));
    await options.redis.set(
      `passkey:auth:${challengeId}`,
      JSON.stringify({ userId: user._id.toString(), challenge }),
      'EX',
      120,
    );
    return {
      challengeId,
      challenge,
      allowCredentials: user.passkeys.map((p) => p.credentialId),
    };
  }

  async function loginWithPasskey(
    res: Response,
    input: PasskeyLoginInput,
    req?: Request,
  ): Promise<AuthSessionResult> {
    if (!options.redis) throw new HttpError(503, 'PASSKEYS_UNAVAILABLE', 'Passkey store unavailable');
    const key = `passkey:auth:${input.challengeId}`;
    const raw = await options.redis.get(key);
    await options.redis.del(key);
    if (!raw) throw new HttpError(400, 'INVALID_CHALLENGE', 'Passkey challenge expired');
    const stored = JSON.parse(raw) as { userId: string; challenge: string };

    const user = await User.findById(stored.userId).exec();
    if (!user || user.isBot) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Account not found');
    }
    const passkey = (user.passkeys ?? []).find((p) => p.credentialId === input.credentialId);
    if (!passkey) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey not recognized');
    }

    const clientDataBuf = fromB64Url(input.clientDataJSON);
    let clientData: { challenge?: string; type?: string };
    try {
      clientData = JSON.parse(clientDataBuf.toString('utf8')) as { challenge?: string; type?: string };
    } catch {
      throw new HttpError(400, 'INVALID_CHALLENGE', 'Malformed clientDataJSON');
    }
    if (clientData.type !== 'webauthn.get' || clientData.challenge !== stored.challenge) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey challenge verification failed');
    }

    const authDataBuf = fromB64Url(input.authenticatorData);
    if (authDataBuf.length < 37 || (authDataBuf[32]! & 0x01) === 0) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'User presence bit missing');
    }
    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signedData = Buffer.concat([authDataBuf, clientDataHash]);
    const sigBuf = fromB64Url(input.signature);
    const pubKey = crypto.createPublicKey({
      key: Buffer.from(passkey.publicKeySpki, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const verified = crypto.verify('sha256', signedData, pubKey, sigBuf);
    if (!verified) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey signature verification failed');
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });
    return {
      user: await toPublicWithAvatar(user),
      accessToken: tokens.signAccess(userId),
    };
  }

  return {
    register,
    login,
    googleAuth,
    linkGoogle,
    mergeAccount,
    getProviders,
    refresh,
    logout,
    getMe,
    listSessions,
    revokeSession,
    revokeOtherSessions,
    createPasskeyRegisterOptions,
    registerPasskey,
    removePasskey,
    createPasskeyLoginOptions,
    loginWithPasskey,
    signAccess: tokens.signAccess,
    issueRefresh: tokens.issueRefresh,
  };
}
