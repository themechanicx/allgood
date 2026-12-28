import { describe, expect, it } from 'vitest';
import {
  derivePinHash,
  verifyChatLockPinWithConfig,
  type ChatLockConfig,
} from './chatLock';

function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}

describe('chatLock PIN hashing', () => {
  it('verifies matching PIN and rejects wrong or malformed PINs', async () => {
    const salt = new Uint8Array(16).fill(7);
    const hash = await derivePinHash('2580', salt);
    const cfg: ChatLockConfig = {
      pinSaltB64: bytesToB64(salt),
      pinHashB64: bytesToB64(hash),
    };

    expect(await verifyChatLockPinWithConfig('2580', cfg)).toBe(true);
    expect(await verifyChatLockPinWithConfig('2581', cfg)).toBe(false);
    expect(await verifyChatLockPinWithConfig('abcd', cfg)).toBe(false);
  });
});
