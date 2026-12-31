'use client';

import { create } from 'zustand';

const STORAGE_PREFIX = 'relay_chat_lock:';
const PBKDF2_ITERATIONS = 310_000;
const LEGACY_PBKDF2_ITERATIONS = 100_000;

export interface ChatLockConfig {
  pinSaltB64: string;
  pinHashB64: string;
  iterations?: number;
  webauthnCredentialId?: string;
  secretCodeSaltB64?: string;
  secretCodeHashB64?: string;
  hideLockedChats?: boolean;
}

function bytesToB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function b64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export async function derivePinHash(
  pin: string,
  saltBytes: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
): Promise<Uint8Array> {
  const safeIterations =
    Number.isInteger(iterations) && iterations >= 100_000 && iterations <= 1_000_000
      ? iterations
      : PBKDF2_ITERATIONS;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto is not available in this environment');
  }
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

export function getChatLockConfig(userId: string): ChatLockConfig | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ChatLockConfig>;
    if (typeof parsed.pinSaltB64 === 'string' && typeof parsed.pinHashB64 === 'string') {
      return {
        pinSaltB64: parsed.pinSaltB64,
        pinHashB64: parsed.pinHashB64,
        ...(typeof parsed.iterations === 'number' &&
        Number.isInteger(parsed.iterations) &&
        parsed.iterations >= 100_000 &&
        parsed.iterations <= 1_000_000
          ? { iterations: parsed.iterations }
          : {}),
        ...(typeof parsed.webauthnCredentialId === 'string'
          ? { webauthnCredentialId: parsed.webauthnCredentialId }
          : {}),
        ...(typeof parsed.secretCodeSaltB64 === 'string'
          ? { secretCodeSaltB64: parsed.secretCodeSaltB64 }
          : {}),
        ...(typeof parsed.secretCodeHashB64 === 'string'
          ? { secretCodeHashB64: parsed.secretCodeHashB64 }
          : {}),
        ...(typeof parsed.hideLockedChats === 'boolean'
          ? { hideLockedChats: parsed.hideLockedChats }
          : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasChatLockPin(userId: string): boolean {
  return Boolean(getChatLockConfig(userId));
}

export function clearChatLockConfig(userId: string): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${userId}`);
  } catch {
    // Ignore storage quota / privacy mode issues.
  }
  useChatLockStore.getState().lockAll();
}

export async function setupChatLockPin(userId: string, pin: string): Promise<ChatLockConfig> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('PIN must be 4 to 6 digits');
  }
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const hash = await derivePinHash(pin, salt, PBKDF2_ITERATIONS);
  const existing = getChatLockConfig(userId);
  const config: ChatLockConfig = {
    pinSaltB64: bytesToB64(salt),
    pinHashB64: bytesToB64(hash),
    iterations: PBKDF2_ITERATIONS,
    ...(existing?.webauthnCredentialId
      ? { webauthnCredentialId: existing.webauthnCredentialId }
      : {}),
  };
  if (typeof window !== 'undefined' && userId) {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(config));
  }
  return config;
}

export async function verifyChatLockPinWithConfig(
  pin: string,
  config: ChatLockConfig,
): Promise<boolean> {
  if (!/^\d{4,6}$/.test(pin)) return false;
  const salt = b64ToBytes(config.pinSaltB64);
  const expected = b64ToBytes(config.pinHashB64);
  const actual = await derivePinHash(pin, salt, config.iterations ?? LEGACY_PBKDF2_ITERATIONS);
  return timingSafeEqual(actual, expected);
}

export async function verifyChatLockPin(userId: string, pin: string): Promise<boolean> {
  const cfg = getChatLockConfig(userId);
  if (!cfg) return false;
  return verifyChatLockPinWithConfig(pin, cfg);
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !window.PublicKeyCredential ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerBiometricUnlock(userId: string, userName: string): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.credentials?.create) return false;
  const existing = getChatLockConfig(userId);
  if (!existing) throw new Error('Set a PIN first before enabling biometric unlock');

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);
  const userHandle = new TextEncoder().encode(userId).slice(0, 32);

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'allgood?' },
      user: {
        id: userHandle,
        name: userName || userId,
        displayName: userName || 'allgood? User',
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
      },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!cred) return false;
  const credentialId = bytesToB64(new Uint8Array(cred.rawId));
  window.localStorage.setItem(
    `${STORAGE_PREFIX}${userId}`,
    JSON.stringify({ ...existing, webauthnCredentialId: credentialId }),
  );
  return true;
}

export async function disableBiometricUnlock(userId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const existing = getChatLockConfig(userId);
  if (!existing) return;
  const rest: ChatLockConfig = {
    pinSaltB64: existing.pinSaltB64,
    pinHashB64: existing.pinHashB64,
  };
  window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(rest));
}

export async function verifyBiometricUnlock(userId: string): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.credentials?.get) return false;
  const existing = getChatLockConfig(userId);
  if (!existing?.webauthnCredentialId) return false;

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);
  const rawId = b64ToBytes(existing.webauthnCredentialId);

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ type: 'public-key', id: rawId as unknown as BufferSource }],
      userVerification: 'required',
      timeout: 60_000,
    },
  });
  return Boolean(assertion);
}

export async function setupChatLockSecretCode(
  userId: string,
  code: string,
  hideLockedChats: boolean,
): Promise<void> {
  const existing = getChatLockConfig(userId);
  if (!existing) throw new Error('Set a chat lock PIN first');
  const trimmed = code.trim().toLowerCase();
  if (trimmed.length < 3 || trimmed.length > 32) {
    throw new Error('Secret code must be 3 to 32 characters');
  }
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const hash = await derivePinHash(trimmed, salt);
  if (typeof window !== 'undefined' && userId) {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${userId}`,
      JSON.stringify({
        ...existing,
        secretCodeSaltB64: bytesToB64(salt),
        secretCodeHashB64: bytesToB64(hash),
        hideLockedChats,
      }),
    );
  }
}

export async function verifyChatLockSecretCode(
  userId: string,
  candidate: string,
): Promise<boolean> {
  const cfg = getChatLockConfig(userId);
  if (!cfg?.secretCodeSaltB64 || !cfg.secretCodeHashB64) return false;
  const trimmed = candidate.trim().toLowerCase();
  if (!trimmed) return false;
  const actual = await derivePinHash(trimmed, b64ToBytes(cfg.secretCodeSaltB64));
  return timingSafeEqual(actual, b64ToBytes(cfg.secretCodeHashB64));
}

export function shouldHideLockedChats(userId: string): boolean {
  return Boolean(getChatLockConfig(userId)?.hideLockedChats);
}

interface ChatLockStoreState {
  unlockedConvIds: Record<string, true>;
  unlockConversation: (conversationId: string) => void;
  lockConversation: (conversationId: string) => void;
  lockAll: () => void;
}

export const useChatLockStore = create<ChatLockStoreState>((set) => ({
  unlockedConvIds: {},
  unlockConversation: (conversationId) =>
    set((s) => ({ unlockedConvIds: { ...s.unlockedConvIds, [conversationId]: true } })),
  lockConversation: (conversationId) =>
    set((s) => {
      const next = { ...s.unlockedConvIds };
      delete next[conversationId];
      return { unlockedConvIds: next };
    }),
  lockAll: () => set({ unlockedConvIds: {} }),
}));
