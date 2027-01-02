import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import os from 'node:os';
import { Worker } from 'node:worker_threads';

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;
const SCRYPT_MAXMEM = 32 * 1024 * 1024;
const SCRYPT_PREFIX = '$scrypt$';
const BCRYPT_REGEX = /^\$2[aby]\$\d{2}\$/;

const MAX_CONCURRENT_SCRYPT = Math.min(4, Math.max(2, os.availableParallelism?.() ?? 2));
const MAX_BCRYPT_WORKERS = 2;
const BCRYPT_WORKER_IDLE_MS = 60_000;

const require = createRequire(import.meta.url);
let cachedBcryptPath: string | null = null;

function resolveBcryptPath(): string {
  if (!cachedBcryptPath) {
    cachedBcryptPath = require.resolve('bcryptjs');
  }
  return cachedBcryptPath;
}

// Async semaphore bounding concurrent native scrypt working sets (<= 64 MiB peak RAM).
let activeScrypt = 0;
const scryptQueue: Array<() => void> = [];

function acquireScryptSlot(): Promise<void> {
  if (activeScrypt < MAX_CONCURRENT_SCRYPT) {
    activeScrypt += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    scryptQueue.push(() => {
      activeScrypt += 1;
      resolve();
    });
  });
}

function releaseScryptSlot(): void {
  activeScrypt = Math.max(0, activeScrypt - 1);
  const next = scryptQueue.shift();
  if (next) next();
}

function deriveScrypt(
  secret: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(secret, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

// Inline CommonJS worker script so bcryptjs verification works identically in
// compiled dist/, tsx dev, and vitest without .ts/.js path mismatches.
const BCRYPT_WORKER_SCRIPT = `
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const bcrypt = require(workerData.bcryptPath);
parentPort.on('message', (msg) => {
  const { id, secret, hash } = msg;
  bcrypt.compare(secret, hash).then(
    (ok) => parentPort.postMessage({ id, ok: Boolean(ok) }),
    (err) => parentPort.postMessage({ id, ok: false, error: err && err.message ? err.message : 'bcrypt_compare_failed' }),
  );
});
`;

interface BcryptJob {
  id: number;
  secret: string;
  hash: string;
  resolve: (ok: boolean) => void;
  reject: (err: Error) => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  currentJob: BcryptJob | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const workerSlots: WorkerSlot[] = [];
const bcryptJobQueue: BcryptJob[] = [];
let nextJobId = 1;

function removeSlot(slot: WorkerSlot): void {
  if (slot.idleTimer) {
    clearTimeout(slot.idleTimer);
    slot.idleTimer = null;
  }
  const idx = workerSlots.indexOf(slot);
  if (idx >= 0) workerSlots.splice(idx, 1);
}

function scheduleWorkerIdleClose(slot: WorkerSlot): void {
  if (slot.idleTimer) clearTimeout(slot.idleTimer);
  slot.worker.unref();
  slot.idleTimer = setTimeout(() => {
    if (!slot.busy) {
      removeSlot(slot);
      void slot.worker.terminate().catch(() => undefined);
    }
  }, BCRYPT_WORKER_IDLE_MS);
  slot.idleTimer.unref?.();
}

function dispatchBcryptQueue(): void {
  if (bcryptJobQueue.length === 0) return;

  let slot = workerSlots.find((s) => !s.busy);
  if (!slot && workerSlots.length < MAX_BCRYPT_WORKERS) {
    const worker = new Worker(BCRYPT_WORKER_SCRIPT, {
      eval: true,
      workerData: { bcryptPath: resolveBcryptPath() },
    });
    slot = { worker, busy: false, currentJob: null, idleTimer: null };
    const capturedSlot = slot;
    workerSlots.push(capturedSlot);

    worker.on('message', (msg: { id: number; ok: boolean }) => {
      const job = capturedSlot.currentJob;
      capturedSlot.currentJob = null;
      capturedSlot.busy = false;
      if (job && job.id === msg.id) {
        job.resolve(Boolean(msg.ok));
      }
      if (bcryptJobQueue.length > 0) {
        dispatchBcryptQueue();
      } else {
        scheduleWorkerIdleClose(capturedSlot);
      }
    });

    worker.on('error', (err) => {
      const job = capturedSlot.currentJob;
      capturedSlot.currentJob = null;
      capturedSlot.busy = false;
      removeSlot(capturedSlot);
      if (job) job.reject(err instanceof Error ? err : new Error(String(err)));
      dispatchBcryptQueue();
    });

    worker.on('exit', () => {
      const job = capturedSlot.currentJob;
      capturedSlot.currentJob = null;
      capturedSlot.busy = false;
      removeSlot(capturedSlot);
      if (job) job.reject(new Error('Password verification worker exited unexpectedly'));
      dispatchBcryptQueue();
    });
  }

  if (!slot) return;
  const job = bcryptJobQueue.shift();
  if (!job) return;

  if (slot.idleTimer) {
    clearTimeout(slot.idleTimer);
    slot.idleTimer = null;
  }
  slot.busy = true;
  slot.currentJob = job;
  slot.worker.ref();
  slot.worker.postMessage({ id: job.id, secret: job.secret, hash: job.hash });
}

function verifyLegacyBcryptOffMainThread(secret: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    bcryptJobQueue.push({
      id: nextJobId++,
      secret,
      hash: storedHash,
      resolve,
      reject,
    });
    dispatchBcryptQueue();
  });
}

export async function hashPassword(secret: string): Promise<string> {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  await acquireScryptSlot();
  try {
    const derived = await deriveScrypt(secret, salt, SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: SCRYPT_MAXMEM,
    });
    return `${SCRYPT_PREFIX}n=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
  } finally {
    releaseScryptSlot();
  }
}

export function isScryptHash(storedHash: string): boolean {
  return typeof storedHash === 'string' && storedHash.startsWith(SCRYPT_PREFIX);
}

export function isLegacyBcryptHash(storedHash: string): boolean {
  return typeof storedHash === 'string' && BCRYPT_REGEX.test(storedHash);
}

export function needsRehash(storedHash: string): boolean {
  if (isLegacyBcryptHash(storedHash)) return true;
  if (!isScryptHash(storedHash)) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 5) return true;
  const params = new Map(
    parts[2]!.split(',').map((pair) => {
      const [k, v] = pair.split('=');
      return [k, Number(v)] as const;
    }),
  );
  const n = params.get('n') ?? 0;
  const r = params.get('r') ?? 0;
  const p = params.get('p') ?? 0;
  return n < SCRYPT_N || r < SCRYPT_R || p < SCRYPT_P;
}

export async function verifyPassword(secret: string, storedHash: string): Promise<boolean> {
  if (typeof secret !== 'string' || typeof storedHash !== 'string' || storedHash.length === 0) {
    return false;
  }

  if (isScryptHash(storedHash)) {
    const parts = storedHash.split('$');
    if (parts.length !== 5 || parts[1] !== 'scrypt') return false;
    const paramPairs = parts[2]!.split(',');
    const params: Record<string, number> = {};
    for (const pair of paramPairs) {
      const [k, v] = pair.split('=');
      if (!k || !v) return false;
      const num = Number(v);
      if (!Number.isInteger(num)) return false;
      params[k] = num;
    }

    const n = params.n ?? 0;
    const r = params.r ?? 0;
    const p = params.p ?? 0;
    if (!isPowerOfTwo(n) || n < 1024 || n > 131_072 || r < 1 || r > 16 || p < 1 || p > 4) {
      return false;
    }

    const salt = Buffer.from(parts[3]!, 'base64url');
    const expected = Buffer.from(parts[4]!, 'base64url');
    if (salt.length < 8 || expected.length < 32 || expected.length > 128) {
      return false;
    }

    const requiredMem = 128 * n * r;
    const maxmem = Math.min(128 * 1024 * 1024, Math.max(SCRYPT_MAXMEM, requiredMem * 2));

    await acquireScryptSlot();
    try {
      const derived = await deriveScrypt(secret, salt, expected.length, { N: n, r, p, maxmem });
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    } finally {
      releaseScryptSlot();
    }
  }

  if (isLegacyBcryptHash(storedHash)) {
    try {
      return await verifyLegacyBcryptOffMainThread(secret, storedHash);
    } catch {
      return false;
    }
  }

  return false;
}

let dummyHashPromise: Promise<string> | null = null;

export async function verifyDummyPassword(secret: string): Promise<void> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('allgood-dummy-password-never-matches');
  }
  const dummyHash = await dummyHashPromise;
  await verifyPassword(secret, dummyHash);
}

export async function closePasswordWorkers(): Promise<void> {
  const slots = workerSlots.splice(0, workerSlots.length);
  await Promise.allSettled(
    slots.map(async (slot) => {
      if (slot.idleTimer) {
        clearTimeout(slot.idleTimer);
        slot.idleTimer = null;
      }
      await slot.worker.terminate();
    }),
  );
}
