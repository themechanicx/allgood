import { describe, expect, it } from 'vitest';
import {
  computeSafetyNumber,
  decryptE2eeBytes,
  decryptE2eeMessage,
  encryptE2eeBytes,
  encryptE2eeMessage,
  exportEncryptedKeyBackup,
  exportPublicKeyJwk,
  generateDeviceIdentityKeyPair,
  importEncryptedKeyBackup,
} from './crypto.js';

describe('E2EE Web Crypto primitives (ECDH P-256 + HKDF-SHA256 + AES-256-GCM)', () => {
  it('round-trips plaintext between two ECDH keypairs with unique salt/iv per message', async () => {
    const alice = await generateDeviceIdentityKeyPair(false);
    const bob = await generateDeviceIdentityKeyPair(false);
    const alicePub = await exportPublicKeyJwk(alice.publicKey);
    const bobPub = await exportPublicKeyJwk(bob.publicKey);
    const aad = 'conv1|alice|client1|v1';

    const p1 = await encryptE2eeMessage({
      myPrivateKey: alice.privateKey,
      peerPublicKeyJwk: bobPub,
      plaintext: 'Top secret allgood? message',
      aad,
    });
    const p2 = await encryptE2eeMessage({
      myPrivateKey: alice.privateKey,
      peerPublicKeyJwk: bobPub,
      plaintext: 'Top secret allgood? message',
      aad,
    });
    expect(p1.ivB64).not.toBe(p2.ivB64);
    expect(p1.saltB64).not.toBe(p2.saltB64);
    expect(p1.ciphertextB64).not.toBe(p2.ciphertextB64);

    const decBob = await decryptE2eeMessage({
      myPrivateKey: bob.privateKey,
      peerPublicKeyJwk: alicePub,
      payload: p1,
      aad,
    });
    expect(decBob).toBe('Top secret allgood? message');

    // Sender can also decrypt own sent message using peer public key
    const decAlice = await decryptE2eeMessage({
      myPrivateKey: alice.privateKey,
      peerPublicKeyJwk: bobPub,
      payload: p1,
      aad,
    });
    expect(decAlice).toBe('Top secret allgood? message');
  });

  it('rejects tampered ciphertext, mismatched AAD, and wrong recipient key', async () => {
    const alice = await generateDeviceIdentityKeyPair(false);
    const bob = await generateDeviceIdentityKeyPair(false);
    const eve = await generateDeviceIdentityKeyPair(false);
    const alicePub = await exportPublicKeyJwk(alice.publicKey);
    const bobPub = await exportPublicKeyJwk(bob.publicKey);
    const aad = 'conv1|alice|client2|v1';

    const payload = await encryptE2eeMessage({
      myPrivateKey: alice.privateKey,
      peerPublicKeyJwk: bobPub,
      plaintext: 'Verify integrity',
      aad,
    });

    const flipped = {
      ...payload,
      ciphertextB64: payload.ciphertextB64.slice(0, -2) + (payload.ciphertextB64.endsWith('AA') ? 'BB' : 'AA'),
    };
    await expect(
      decryptE2eeMessage({ myPrivateKey: bob.privateKey, peerPublicKeyJwk: alicePub, payload: flipped, aad }),
    ).rejects.toThrow();

    await expect(
      decryptE2eeMessage({
        myPrivateKey: bob.privateKey,
        peerPublicKeyJwk: alicePub,
        payload,
        aad: 'conv1|alice|tampered|v1',
      }),
    ).rejects.toThrow();

    await expect(
      decryptE2eeMessage({ myPrivateKey: eve.privateKey, peerPublicKeyJwk: alicePub, payload, aad }),
    ).rejects.toThrow();
  });

  it('produces symmetric 60-digit Safety Numbers', async () => {
    const alice = await generateDeviceIdentityKeyPair(false);
    const bob = await generateDeviceIdentityKeyPair(false);
    const alicePub = await exportPublicKeyJwk(alice.publicKey);
    const bobPub = await exportPublicKeyJwk(bob.publicKey);

    const sAB = await computeSafetyNumber(alicePub, bobPub);
    const sBA = await computeSafetyNumber(bobPub, alicePub);
    expect(sAB).toBe(sBA);
    expect(sAB.split(' ')).toHaveLength(12);
    expect(sAB).toMatch(/^(\d{5} ){11}\d{5}$/);
  });

  it('encrypts/decrypts binary attachments and passphrase key backups', async () => {
    const raw = new Uint8Array(new ArrayBuffer(4));
    raw.set([10, 20, 30, 40]);
    const enc = await encryptE2eeBytes(raw);
    const dec = await decryptE2eeBytes(enc.encryptedBytes, enc.keyB64, enc.ivB64);
    expect(Array.from(dec)).toEqual([10, 20, 30, 40]);

    const extractable = await generateDeviceIdentityKeyPair(true);
    const privateJwk = await globalThis.crypto.subtle.exportKey('jwk', extractable.privateKey);
    const backup = await exportEncryptedKeyBackup(privateJwk, 'super-secret-passphrase');
    const restored = await importEncryptedKeyBackup(backup, 'super-secret-passphrase');
    expect(restored.d).toBe(privateJwk.d);
    await expect(importEncryptedKeyBackup(backup, 'wrong-passphrase')).rejects.toThrow();
    await expect(
      importEncryptedKeyBackup({ ...backup, iterations: 9_999_999 }, 'super-secret-passphrase'),
    ).rejects.toThrow(/unsafe PBKDF2/i);
  }, 20_000);
});
