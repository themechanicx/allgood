import { describe, expect, it } from 'vitest';
import {
  crc8,
  decodeAcousticSamples,
  decodeFrequenciesToText,
  encodeAcousticFrame,
  synthesizeAcousticPcm,
} from './acousticModem';

describe('acousticModem', () => {
  it('round-trips short ASCII contact payloads through PCM synthesis and Goertzel decoding', () => {
    const payload = 'relay:c:+919876543210:Mohit';
    const pcm = synthesizeAcousticPcm(payload, 48_000);
    const decoded = decodeAcousticSamples(pcm, 48_000);
    expect(decoded).toBe(payload);
  });

  it('round-trips UTF-8 note text', () => {
    const payload = 'Hi! Room 12B · 5pm';
    const pcm = synthesizeAcousticPcm(payload, 44_100);
    expect(decodeAcousticSamples(pcm, 44_100)).toBe(payload);
  });

  it('rejects corrupted CRC checksums', () => {
    const frame = encodeAcousticFrame('hello');
    frame[frame.length - 1] = (frame[frame.length - 1]! ^ 0xff) & 0xff;
    const nibbles: number[] = [];
    for (const byte of frame) {
      nibbles.push((byte >> 4) & 0x0f, byte & 0x0f);
    }
    expect(decodeFrequenciesToText(nibbles)).toBeNull();
  });

  it('computes deterministic CRC-8 and rejects oversized payloads', () => {
    expect(crc8(new Uint8Array([0x01, 0x02, 0x03]))).toBe(crc8(new Uint8Array([0x01, 0x02, 0x03])));
    expect(() => encodeAcousticFrame('a'.repeat(120))).toThrow();
  });
});
