import { monitorEventLoopDelay } from 'node:perf_hooks';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import {
  closePasswordWorkers,
  hashPassword,
  isLegacyBcryptHash,
  isScryptHash,
  needsRehash,
  verifyPassword,
} from '../src/lib/password.js';
import { User } from '../src/modules/users/user.model.js';
import { makeApp } from './setup.js';

describe('Off-main-thread password hashing (crypto.scrypt + legacy bcrypt worker pool)', () => {
  afterAll(async () => {
    await closePasswordWorkers();
  });

  it('hashes with OWASP scrypt parameters (N=16384,r=8,p=1) and rejects tampered or malformed hashes', async () => {
    const hash = await hashPassword('CorrectHorseBatteryStaple!99');
    expect(isScryptHash(hash)).toBe(true);
    expect(hash.startsWith('$scrypt$n=16384,r=8,p=1$')).toBe(true);
    expect(needsRehash(hash)).toBe(false);

    expect(await verifyPassword('CorrectHorseBatteryStaple!99', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword!99', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
    expect(await verifyPassword('any', '')).toBe(false);
    expect(await verifyPassword('any', '$scrypt$n=999999999,r=8,p=1$aaaa$bbbb')).toBe(false);
    expect(await verifyPassword('any', 'plaintext-not-a-hash')).toBe(false);
  });

  it('verifies legacy $2a$ and $2b$ bcrypt hashes off the main thread and transparently upgrades on login', async () => {
    const legacyHash = await bcrypt.hash('LegacyPass!2025', 10);
    expect(isLegacyBcryptHash(legacyHash)).toBe(true);
    expect(needsRehash(legacyHash)).toBe(true);

    expect(await verifyPassword('LegacyPass!2025', legacyHash)).toBe(true);
    expect(await verifyPassword('WrongLegacyPass', legacyHash)).toBe(false);

    // End-to-end login with legacy bcrypt hash stored in MongoDB
    const { app } = makeApp();
    const user = await User.create({
      email: 'legacy-bcrypt-user@example.test',
      passwordHash: legacyHash,
      name: 'Legacy User',
      isDemo: false,
      isBot: false,
    });

    const loginRes1 = await request(app).post('/api/auth/login').send({
      email: 'legacy-bcrypt-user@example.test',
      password: 'LegacyPass!2025',
    });
    expect(loginRes1.status).toBe(200);
    expect(loginRes1.body.accessToken).toEqual(expect.any(String));

    // Wait briefly for non-blocking background rehash write
    await new Promise((r) => setTimeout(r, 150));
    const upgraded = await User.findById(user._id).lean();
    expect(isScryptHash(upgraded!.passwordHash)).toBe(true);
    expect(needsRehash(upgraded!.passwordHash)).toBe(false);

    // Subsequent login works seamlessly against the upgraded scrypt hash
    const loginRes2 = await request(app).post('/api/auth/login').send({
      email: 'legacy-bcrypt-user@example.test',
      password: 'LegacyPass!2025',
    });
    expect(loginRes2.status).toBe(200);

    // Wrong password still rejected with 401
    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'legacy-bcrypt-user@example.test',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);
  });

  it('keeps main-thread event-loop lag low during 30 concurrent scrypt + legacy bcrypt operations', async () => {
    const sampleScrypt = await hashPassword('concurrent-secret');
    const sampleBcrypt = await bcrypt.hash('legacy-concurrent', 10);

    const monitor = monitorEventLoopDelay({ resolution: 10 });
    monitor.enable();
    try {
      const results = await Promise.all([
        ...Array.from({ length: 12 }, (_, i) => hashPassword(`new-pass-${i}`)),
        ...Array.from({ length: 12 }, () => verifyPassword('concurrent-secret', sampleScrypt)),
        ...Array.from({ length: 6 }, () => verifyPassword('legacy-concurrent', sampleBcrypt)),
      ]);
      expect(results.slice(12).every((v) => v === true)).toBe(true);
    } finally {
      monitor.disable();
    }

    const p99Ms = monitor.percentile(99) / 1e6;
    // Previously pure-JS bcryptjs caused ~2900ms p99 lag; off-main-thread execution keeps it well under 250ms.
    expect(p99Ms).toBeLessThan(250);
  });
});
