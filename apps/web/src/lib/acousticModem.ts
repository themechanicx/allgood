/**
 * Pure Web Audio API FSK acoustic modem for offline short drops (contact cards / notes).
 * Works across Android (including phones without NFC like Motorola Edge 60 Fusion India) & iPhone.
 *
 * Frame layout: [0xA5 (sync), length (1 byte), ...utf8Bytes (<=96), crc8 (1 byte)]
 * Modulation: 4-bit nibbles mapped to 16 distinct tones (1800 Hz + n * 100 Hz),
 * separated by a preamble sync tone (1500 Hz) and end tone (3600 Hz).
 */

export const ACOUSTIC_SAMPLE_RATE = 48_000;
export const ACOUSTIC_PREAMBLE_HZ = 1500;
export const ACOUSTIC_BASE_HZ = 1800;
export const ACOUSTIC_STEP_HZ = 100;
export const ACOUSTIC_END_HZ = 3600;
export const ACOUSTIC_SYMBOL_SEC = 0.095;
export const ACOUSTIC_MAX_PAYLOAD_BYTES = 96;

const SYNC_BYTE = 0xa5;

export function crc8(bytes: Uint8Array): number {
  let crc = 0x00;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i]!;
    for (let b = 0; b < 8; b += 1) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

export function encodeAcousticFrame(text: string): Uint8Array {
  const payload = new TextEncoder().encode(text.trim());
  if (payload.length === 0) throw new Error('Message is empty');
  if (payload.length > ACOUSTIC_MAX_PAYLOAD_BYTES) {
    throw new Error(`Keep sound-wave text under ${ACOUSTIC_MAX_PAYLOAD_BYTES} bytes`);
  }
  const frame = new Uint8Array(payload.length + 3);
  frame[0] = SYNC_BYTE;
  frame[1] = payload.length;
  frame.set(payload, 2);
  frame[payload.length + 2] = crc8(frame.subarray(0, payload.length + 2));
  return frame;
}

export function frameToFrequencies(frame: Uint8Array): number[] {
  const freqs: number[] = [ACOUSTIC_PREAMBLE_HZ, ACOUSTIC_PREAMBLE_HZ];
  for (let i = 0; i < frame.length; i += 1) {
    const byte = frame[i]!;
    freqs.push(ACOUSTIC_BASE_HZ + ((byte >> 4) & 0x0f) * ACOUSTIC_STEP_HZ);
    freqs.push(ACOUSTIC_BASE_HZ + (byte & 0x0f) * ACOUSTIC_STEP_HZ);
  }
  freqs.push(ACOUSTIC_END_HZ);
  return freqs;
}

export function synthesizeAcousticPcm(
  text: string,
  sampleRate: number = ACOUSTIC_SAMPLE_RATE,
): Float32Array {
  const frame = encodeAcousticFrame(text);
  const freqs = frameToFrequencies(frame);
  const samplesPerSymbol = Math.round(sampleRate * ACOUSTIC_SYMBOL_SEC);
  const ramp = Math.min(Math.floor(samplesPerSymbol * 0.12), 200);
  const pcm = new Float32Array(freqs.length * samplesPerSymbol);

  let phase = 0;
  for (let s = 0; s < freqs.length; s += 1) {
    const freq = freqs[s]!;
    const phaseInc = (2 * Math.PI * freq) / sampleRate;
    const offset = s * samplesPerSymbol;
    for (let i = 0; i < samplesPerSymbol; i += 1) {
      let env = 1;
      if (i < ramp) env = i / ramp;
      else if (i >= samplesPerSymbol - ramp) env = (samplesPerSymbol - i) / ramp;
      pcm[offset + i] = Math.sin(phase) * env * 0.65;
      phase += phaseInc;
    }
  }
  return pcm;
}

export function decodeFrequenciesToText(nibbles: number[]): string | null {
  if (nibbles.length < 6 || nibbles.length % 2 !== 0) return null;
  const bytes = new Uint8Array(nibbles.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const hi = nibbles[i * 2]!;
    const lo = nibbles[i * 2 + 1]!;
    if (hi < 0 || hi > 15 || lo < 0 || lo > 15) return null;
    bytes[i] = (hi << 4) | lo;
  }
  if (bytes[0] !== SYNC_BYTE) return null;
  const len = bytes[1]!;
  if (len === 0 || len > ACOUSTIC_MAX_PAYLOAD_BYTES || bytes.length < len + 3) return null;
  const expectedCrc = crc8(bytes.subarray(0, len + 2));
  if (bytes[len + 2] !== expectedCrc) return null;
  return new TextDecoder().decode(bytes.subarray(2, len + 2));
}

function goertzelPower(samples: Float32Array, start: number, count: number, freq: number, sampleRate: number): number {
  const k = Math.round((count * freq) / sampleRate);
  const w = (2 * Math.PI * k) / count;
  const coeff = 2 * Math.cos(w);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < count; i += 1) {
    const q0 = coeff * q1 - q2 + (samples[start + i] ?? 0);
    q2 = q1;
    q1 = q0;
  }
  return q1 * q1 + q2 * q2 - q1 * q2 * coeff;
}

function detectSymbolFreq(samples: Float32Array, start: number, count: number, sampleRate: number): number {
  const candidates: number[] = [ACOUSTIC_PREAMBLE_HZ, ACOUSTIC_END_HZ];
  for (let n = 0; n < 16; n += 1) {
    candidates.push(ACOUSTIC_BASE_HZ + n * ACOUSTIC_STEP_HZ);
  }
  let bestFreq = 0;
  let bestPower = 0;
  for (const f of candidates) {
    const p = goertzelPower(samples, start, count, f, sampleRate);
    if (p > bestPower) {
      bestPower = p;
      bestFreq = f;
    }
  }
  return bestFreq;
}

/**
 * Pure TypeScript decoder (used in tests and offline PCM decoding).
 */
export function decodeAcousticSamples(
  samples: Float32Array,
  sampleRate: number = ACOUSTIC_SAMPLE_RATE,
): string | null {
  const symLen = Math.round(sampleRate * ACOUSTIC_SYMBOL_SEC);
  const totalSymbols = Math.floor(samples.length / symLen);
  const nibbles: number[] = [];
  let inFrame = false;

  for (let s = 0; s < totalSymbols; s += 1) {
    const freq = detectSymbolFreq(samples, s * symLen, symLen, sampleRate);
    if (freq === ACOUSTIC_PREAMBLE_HZ) {
      inFrame = true;
      nibbles.length = 0;
      continue;
    }
    if (!inFrame) continue;
    if (freq === ACOUSTIC_END_HZ) {
      return decodeFrequenciesToText(nibbles);
    }
    const nibble = Math.round((freq - ACOUSTIC_BASE_HZ) / ACOUSTIC_STEP_HZ);
    if (nibble >= 0 && nibble <= 15) {
      nibbles.push(nibble);
    }
  }
  return decodeFrequenciesToText(nibbles);
}

export async function transmitAcousticPayload(text: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API is not available in this browser');
  const ctx = new AudioCtx();
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const pcm = synthesizeAcousticPcm(text, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
    buffer.getChannelData(0).set(pcm);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start();
    });
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export async function startAcousticListener(
  onDecoded: (text: string) => void,
  onLevel?: (rms: number) => void,
): Promise<() => void> {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not available');
  }
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API is not available');

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => undefined);
  }
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);

  const freqBins = new Float32Array(analyser.frequencyBinCount);
  const samplePerBin = ctx.sampleRate / analyser.fftSize;

  let disposed = false;
  let lastBucket = -1;
  let inFrame = false;
  let symbolBuffer: number[] = [];
  let silenceTicks = 0;
  let lastSymbolChangeAt = Date.now();
  const symbolMs = ACOUSTIC_SYMBOL_SEC * 1000;

  const timer = window.setInterval(() => {
    if (disposed) return;
    analyser.getFloatFrequencyData(freqBins);

    const minBin = Math.max(1, Math.floor(1400 / samplePerBin));
    const maxBin = Math.min(freqBins.length - 1, Math.ceil(3800 / samplePerBin));
    let peakDb = -160;
    let peakBin = minBin;
    for (let b = minBin; b <= maxBin; b += 1) {
      const db = freqBins[b]!;
      if (db > peakDb) {
        peakDb = db;
        peakBin = b;
      }
    }
    const level = Math.max(0, Math.min(1, (peakDb + 90) / 60));
    onLevel?.(level);

    if (peakDb < -65) {
      silenceTicks += 1;
      if (inFrame && silenceTicks > 18) {
        const decoded = decodeFrequenciesToText(symbolBuffer);
        if (decoded) onDecoded(decoded);
        inFrame = false;
        symbolBuffer = [];
        lastBucket = -1;
      }
      return;
    }
    silenceTicks = 0;

    const peakFreq = peakBin * samplePerBin;
    let bucket = -2;
    if (Math.abs(peakFreq - ACOUSTIC_PREAMBLE_HZ) <= 55) bucket = -1;
    else if (Math.abs(peakFreq - ACOUSTIC_END_HZ) <= 70) bucket = 16;
    else {
      const n = Math.round((peakFreq - ACOUSTIC_BASE_HZ) / ACOUSTIC_STEP_HZ);
      if (n >= 0 && n <= 15 && Math.abs(peakFreq - (ACOUSTIC_BASE_HZ + n * ACOUSTIC_STEP_HZ)) <= 45) {
        bucket = n;
      }
    }
    if (bucket === -2) return;

    const now = Date.now();
    if (bucket === -1) {
      inFrame = true;
      symbolBuffer = [];
      lastBucket = -1;
      lastSymbolChangeAt = now;
      return;
    }
    if (!inFrame) return;
    if (bucket === 16) {
      const decoded = decodeFrequenciesToText(symbolBuffer);
      if (decoded) onDecoded(decoded);
      inFrame = false;
      symbolBuffer = [];
      lastBucket = -1;
      return;
    }
    if (bucket !== lastBucket || now - lastSymbolChangeAt >= symbolMs * 1.15) {
      if (symbolBuffer.length < (ACOUSTIC_MAX_PAYLOAD_BYTES + 4) * 2) {
        symbolBuffer.push(bucket);
      }
      lastBucket = bucket;
      lastSymbolChangeAt = now;
    }
  }, 24);

  return () => {
    disposed = true;
    window.clearInterval(timer);
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => undefined);
  };
}
