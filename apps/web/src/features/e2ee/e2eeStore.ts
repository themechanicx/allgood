'use client';

import {
  computePublicKeyFingerprint,
  decryptE2eeMessage,
  encryptE2eeMessage,
  exportPublicKeyJwk,
  generateDeviceIdentityKeyPair,
  type EncryptedPayloadDTO,
  type PublicEcJwk,
} from '@chat/shared';
import { apiFetch } from '@/lib/api';

const DB_NAME = 'relay-e2ee-v1';
const STORE_NAME = 'identity';

export interface LocalDeviceIdentity {
  userId: string;
  deviceId: string;
  privateKey: CryptoKey;
  publicKeyJwk: PublicEcJwk;
  fingerprint: string;
}

const memoryFallback = new Map<string, LocalDeviceIdentity>();
const registeredForSession = new Set<string>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function readStored(userId: string): Promise<LocalDeviceIdentity | null> {
  const mem = memoryFallback.get(userId);
  if (mem) return mem;
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(userId);
      req.onsuccess = () => resolve((req.result as LocalDeviceIdentity | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeStored(identity: LocalDeviceIdentity): Promise<void> {
  memoryFallback.set(identity.userId, identity);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(identity, identity.userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent;
  if (/Mobile|Android|iPhone/i.test(ua)) return 'Mobile Browser';
  if (/Chrome/i.test(ua)) return 'Chrome Browser';
  if (/Firefox/i.test(ua)) return 'Firefox Browser';
  if (/Safari/i.test(ua)) return 'Safari Browser';
  return 'Web Browser';
}

const inFlightIdentity = new Map<string, Promise<LocalDeviceIdentity>>();

export async function getOrCreateIdentity(userId: string): Promise<LocalDeviceIdentity> {
  const inflight = inFlightIdentity.get(userId);
  if (inflight) return inflight;
  const task = (async () => {
    const existing = await readStored(userId);
    if (existing) return existing;
    const pair = await generateDeviceIdentityKeyPair(false);
    const publicKeyJwk = await exportPublicKeyJwk(pair.publicKey);
    const fingerprint = await computePublicKeyFingerprint(publicKeyJwk);
    const deviceId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev_${crypto.randomUUID()}`
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const identity: LocalDeviceIdentity = {
      userId,
      deviceId,
      privateKey: pair.privateKey,
      publicKeyJwk,
      fingerprint,
    };
    await writeStored(identity);
    return identity;
  })();
  inFlightIdentity.set(userId, task);
  try {
    return await task;
  } finally {
    inFlightIdentity.delete(userId);
  }
}

export async function ensureDeviceKeyRegistered(userId: string): Promise<LocalDeviceIdentity | null> {
  if (!userId || typeof crypto === 'undefined' || !crypto.subtle) return null;
  const identity = await getOrCreateIdentity(userId);
  const sessionKey = `${userId}:${identity.deviceId}`;
  if (!registeredForSession.has(sessionKey)) {
    await apiFetch('/api/keys/devices', {
      method: 'POST',
      body: JSON.stringify({
        deviceId: identity.deviceId,
        deviceLabel: getDeviceLabel(),
        publicKeyJwk: identity.publicKeyJwk,
      }),
    });
    registeredForSession.add(sessionKey);
  }
  return identity;
}

export async function rotateDeviceKey(userId: string): Promise<LocalDeviceIdentity> {
  const prev = await readStored(userId);
  if (prev) {
    await apiFetch(`/api/keys/devices/${encodeURIComponent(prev.deviceId)}`, {
      method: 'DELETE',
    }).catch(() => undefined);
    registeredForSession.delete(`${userId}:${prev.deviceId}`);
  }
  memoryFallback.delete(userId);
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(userId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  const fresh = await ensureDeviceKeyRegistered(userId);
  if (!fresh) throw new Error('Web Crypto is unavailable');
  return fresh;
}

export async function encryptForPeer(params: {
  myUserId: string;
  peerUserId: string;
  conversationId: string;
  clientId: string;
  plaintext: string;
}): Promise<EncryptedPayloadDTO> {
  const identity = await ensureDeviceKeyRegistered(params.myUserId);
  if (!identity) throw new Error('End-to-end encryption unavailable in this browser');
  const peerKeys = await apiFetch<
    { deviceId: string; publicKeyJwk: PublicEcJwk; fingerprint: string }[]
  >(`/api/keys/users/${encodeURIComponent(params.peerUserId)}`);
  const peerKey = peerKeys[0];
  if (!peerKey) {
    throw new Error('Recipient has not initialized an encryption key yet. Ask them to open allgood?.');
  }
  const aad = `${params.conversationId}|${params.myUserId}|${params.clientId}|v1`;
  const blob = await encryptE2eeMessage({
    myPrivateKey: identity.privateKey,
    peerPublicKeyJwk: peerKey.publicKeyJwk,
    plaintext: params.plaintext,
    aad,
  });
  return {
    ...blob,
    senderDeviceId: identity.deviceId,
    senderPublicKeyJwk: identity.publicKeyJwk,
    recipientDeviceId: peerKey.deviceId,
    recipientPublicKeyJwk: peerKey.publicKeyJwk,
  };
}

export async function decryptMessagePayload(params: {
  myUserId: string;
  senderId: string | null;
  conversationId: string;
  clientId: string;
  payload: EncryptedPayloadDTO;
}): Promise<string> {
  const identity = await getOrCreateIdentity(params.myUserId);
  const aad = `${params.conversationId}|${params.senderId ?? ''}|${params.clientId}|v1`;
  const isSender = params.senderId === params.myUserId;
  const peerPub = isSender
    ? params.payload.recipientPublicKeyJwk
    : params.payload.senderPublicKeyJwk;
  return decryptE2eeMessage({
    myPrivateKey: identity.privateKey,
    peerPublicKeyJwk: peerPub,
    payload: {
      version: params.payload.version,
      alg: params.payload.alg,
      saltB64: params.payload.saltB64,
      ivB64: params.payload.ivB64,
      ciphertextB64: params.payload.ciphertextB64,
    },
    aad,
  });
}
