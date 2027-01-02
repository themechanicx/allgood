import crypto from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  DPDP_NOTICE_VERSION,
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
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import { recordSecurityAudit } from '../../lib/audit.js';
import { getAllowedWebOrigins } from '../../lib/origins.js';
import {
  hashPassword,
  needsRehash,
  verifyDummyPassword,
  verifyPassword,
} from '../../lib/password.js';
import type { StorageService } from '../../lib/storage.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import type { PushService } from '../push/push.service.js';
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

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
}

export interface AuthServiceOptions {
  googleClientId?: string;
  webOrigin?: string;
  conversationService?: ConversationService;
  pushService?: PushService;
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

    const passwordHash = await hashPassword(input.password);

    let user: UserDocument;
    try {
      user = await User.create({
        email: resolvedEmail,
        ...(resolvedPhone ? { phone: resolvedPhone } : {}),
        passwordHash,
        name: input.name,
        lastActiveAt: new Date(),
        dpdpConsent: {
          noticeVersion: input.dpdpNoticeVersion || DPDP_NOTICE_VERSION,
          consentedAt: input.dpdpConsentAccepted === false ? null : new Date(),
          ageConfirmed18Plus: Boolean(input.ageConfirmed18Plus),
          optionalConsents: {
            aiAndTranslation: true,
            pushNotifications: true,
            scamShieldGuardian: true,
          },
          nomineeName: null,
          nomineeContact: null,
        },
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
    recordSecurityAudit({ actorId: userId, action: 'register', ip: req?.ip, outcome: 'success', log: req?.log });
    if (input.dpdpConsentAccepted) {
      recordSecurityAudit({
        actorId: userId,
        action: 'dpdp_consent_granted',
        ip: req?.ip,
        outcome: 'success',
        meta: {
          noticeVersion: input.dpdpNoticeVersion || DPDP_NOTICE_VERSION,
          ageConfirmed18Plus: Boolean(input.ageConfirmed18Plus),
        },
        log: req?.log,
      });
    }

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
      await verifyDummyPassword(input.password);
      recordSecurityAudit({ action: 'login', ip: req?.ip, outcome: 'failure', log: req?.log });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      recordSecurityAudit({ actorId: user._id.toString(), action: 'login', ip: req?.ip, outcome: 'failure', log: req?.log });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.twoStepPinHash) {
      if (!input.twoStepPin) {
        throw new HttpError(403, 'TWO_STEP_REQUIRED', 'Enter your 6-digit two-step verification PIN');
      }
      const pinOk = await verifyPassword(input.twoStepPin, user.twoStepPinHash);
      if (!pinOk) {
        recordSecurityAudit({ actorId: user._id.toString(), action: 'login_two_step', ip: req?.ip, outcome: 'failure', log: req?.log });
        throw new HttpError(401, 'INVALID_TWO_STEP_PIN', 'Incorrect two-step verification PIN');
      }
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });

    // Transparently upgrade legacy bcrypt hashes to off-main-thread scrypt on successful login.
    const upgradeFields: Record<string, unknown> = { lastActiveAt: new Date() };
    if (needsRehash(user.passwordHash)) {
      upgradeFields.passwordHash = await hashPassword(input.password).catch(() => undefined);
      if (upgradeFields.passwordHash === undefined) delete upgradeFields.passwordHash;
    }
    if (user.twoStepPinHash && input.twoStepPin && needsRehash(user.twoStepPinHash)) {
      upgradeFields.twoStepPinHash = await hashPassword(input.twoStepPin).catch(() => undefined);
      if (upgradeFields.twoStepPinHash === undefined) delete upgradeFields.twoStepPinHash;
    }
    void User.updateOne({ _id: user._id }, { $set: upgradeFields }).catch(() => undefined);
    recordSecurityAudit({ actorId: userId, action: 'login', ip: req?.ip, outcome: 'success', log: req?.log });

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
      const passwordHash = await hashPassword(randomPassword);
      const displayName = (payload.name?.trim() || normalizedEmail.split('@')[0] || 'allgood? User').slice(0, 50);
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
    recordSecurityAudit({ actorId: userId, action: 'google_login', ip: req?.ip, outcome: 'success', log: req?.log });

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
        'That Google account already belongs to another allgood? account. Use "Merge duplicate account" in Settings to combine them.',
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
        throw new HttpError(404, 'NOT_FOUND', 'No allgood? account found for that Google login');
      }
    } else if (input.identifier && input.password) {
      source = await findUserByIdentifier(input.identifier);
      if (!source || source.isBot) {
        await verifyDummyPassword(input.password);
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password for the other account');
      }
      const valid = await verifyPassword(input.password, source.passwordHash);
      if (!valid) {
        recordSecurityAudit({ actorId: targetUserId, targetId: source._id.toString(), action: 'account_merge_attempt', outcome: 'failure' });
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password for the other account');
      }
      if (source.twoStepPinHash) {
        if (!input.twoStepPin) {
          throw new HttpError(403, 'TWO_STEP_REQUIRED', 'Enter the 6-digit two-step verification PIN for the other account');
        }
        const pinOk = await verifyPassword(input.twoStepPin, source.twoStepPinHash);
        if (!pinOk) {
          recordSecurityAudit({ actorId: targetUserId, targetId: source._id.toString(), action: 'account_merge_attempt', outcome: 'failure' });
          throw new HttpError(401, 'INVALID_TWO_STEP_PIN', 'Incorrect two-step verification PIN for the other account');
        }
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
    void User.updateOne({ _id: userId }, { $set: { lastActiveAt: new Date() } }).catch(() => undefined);
    return {
      accessToken: tokens.signAccess(userId),
    };
  }

  async function logout(req: Request, res: Response): Promise<void> {
    const currentHash = getCurrentRefreshHash(req);
    let logoutUserId: string | null = null;
    if (currentHash) {
      const tokenDoc = await RefreshToken.findOne({ hash: currentHash }, { userId: 1 }).lean();
      if (tokenDoc?.userId) logoutUserId = tokenDoc.userId.toString();
    }
    await tokens.revokeRefreshByCookie(req, res);
    if (logoutUserId) {
      await User.updateOne({ _id: logoutUserId }, { $inc: { nativePushEpoch: 1 } }).catch(() => undefined);
      options.pushService?.disconnectNativeStreams(logoutUserId);
      recordSecurityAudit({ actorId: logoutUserId, action: 'logout', ip: req.ip, outcome: 'success', log: req.log });
    }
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
    await User.updateOne({ _id: userId }, { $inc: { nativePushEpoch: 1 } }).catch(() => undefined);
    options.pushService?.disconnectNativeStreams(userId);
    recordSecurityAudit({ actorId: userId, action: 'sessions_revoked_others', ip: req.ip, outcome: 'success', log: req.log, meta: { revokedCount: res.modifiedCount } });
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
    let clientData: { challenge?: string; type?: string; origin?: string };
    try {
      clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
        challenge?: string;
        type?: string;
        origin?: string;
      };
    } catch {
      throw new HttpError(400, 'INVALID_CHALLENGE', 'Malformed clientDataJSON');
    }
    if (clientData.type !== 'webauthn.get' || clientData.challenge !== stored.challenge) {
      recordSecurityAudit({ actorId: user._id.toString(), action: 'passkey_login', ip: req?.ip, outcome: 'failure', log: req?.log });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey challenge verification failed');
    }

    const allowedOrigins = getAllowedWebOrigins(options.webOrigin ?? 'http://localhost:3000');
    const matchedOrigin = allowedOrigins.find((o) => clientData.origin === o);
    if (!matchedOrigin) {
      recordSecurityAudit({ actorId: user._id.toString(), action: 'passkey_login', ip: req?.ip, outcome: 'blocked', log: req?.log, meta: { reason: 'origin_mismatch' } });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey origin verification failed');
    }
    const expectedUrl = new URL(matchedOrigin);

    const authDataBuf = fromB64Url(input.authenticatorData);
    if (authDataBuf.length < 37 || (authDataBuf[32]! & 0x01) === 0) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'User presence bit missing');
    }
    const expectedRpIdHash = crypto.createHash('sha256').update(expectedUrl.hostname).digest();
    const actualRpIdHash = authDataBuf.subarray(0, 32);
    if (!crypto.timingSafeEqual(actualRpIdHash, expectedRpIdHash)) {
      recordSecurityAudit({ actorId: user._id.toString(), action: 'passkey_login', ip: req?.ip, outcome: 'blocked', log: req?.log, meta: { reason: 'rp_id_mismatch' } });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey RP ID verification failed');
    }

    const signCount = authDataBuf.readUInt32BE(33);
    if (passkey.counter > 0 && signCount > 0 && signCount <= passkey.counter) {
      recordSecurityAudit({ actorId: user._id.toString(), action: 'passkey_login', ip: req?.ip, outcome: 'blocked', log: req?.log, meta: { reason: 'counter_replay' } });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey signature counter mismatch');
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
      recordSecurityAudit({ actorId: user._id.toString(), action: 'passkey_login', ip: req?.ip, outcome: 'failure', log: req?.log });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Passkey signature verification failed');
    }

    if (signCount > passkey.counter) {
      passkey.counter = signCount;
      user.markModified('passkeys');
      await user.save();
    }

    const userId = user._id.toString();
    await tokens.issueRefresh(res, userId, { req });
    recordSecurityAudit({ actorId: userId, action: 'passkey_login', ip: req?.ip, outcome: 'success', log: req?.log });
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
