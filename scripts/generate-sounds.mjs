import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const SAMPLE_RATE = 44100;

function writeWav(filePath, samples) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32); // Block align
  buf.writeUInt16LE(16, 34); // Bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  fs.writeFileSync(filePath, buf);
  console.log(`Wrote ${filePath} (${buf.length} bytes, ${(samples.length / SAMPLE_RATE).toFixed(2)}s)`);
}

function addWarmTone(out, freq, startSec, durationSec, gain, harmonicMix = 0.25) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(durationSec * SAMPLE_RATE);
  const attack = Math.max(1, Math.floor(0.012 * SAMPLE_RATE));

  for (let i = 0; i < length; i += 1) {
    const idx = start + i;
    if (idx < 0 || idx >= out.length) continue;
    const t = i / SAMPLE_RATE;
    const envAttack = i < attack ? i / attack : 1;
    const envDecay = Math.exp(-3.1 * (t / durationSec));
    const tailFade = i > length - 220 ? Math.max(0, (length - i) / 220) : 1;
    const env = envAttack * envDecay * tailFade;

    const w1 = Math.sin(2 * Math.PI * freq * t);
    const w2 = Math.sin(2 * Math.PI * freq * 2 * t) * harmonicMix;
    const w3 = Math.sin(2 * Math.PI * freq * 3 * t) * (harmonicMix * 0.22);
    const detune = Math.sin(2 * Math.PI * (freq * 1.003) * t) * 0.14;
    out[idx] += (w1 + w2 + w3 + detune) * 0.62 * gain * env;
  }
}

function addSoftFeedbackDelay(samples, delaySec, decay) {
  const delaySamples = Math.floor(delaySec * SAMPLE_RATE);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    let val = samples[i];
    if (i >= delaySamples) {
      val += out[i - delaySamples] * decay;
    }
    out[i] = val;
  }
  return out;
}

function normalize(samples, peakTarget = 0.86) {
  let maxAbs = 0.0001;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = peakTarget / maxAbs;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = samples[i] * scale;
  }
  return out;
}

// 1. Relay Nostalgia Call Ringtone (~2.8s warm marimba / electric-piano arpeggio in D major)
//    Notes: D5 -> F#5 -> A5 -> D6 -> B5 -> A5 (+ gentle warm shimmer repeat)
function generateCallRingtone() {
  const totalSec = 2.8;
  const raw = new Float32Array(Math.floor(totalSec * SAMPLE_RATE));

  // Soft warm pad root chord (D3 + A3)
  addWarmTone(raw, 146.83, 0.0, 2.55, 0.14, 0.08);
  addWarmTone(raw, 220.0, 0.0, 2.55, 0.11, 0.08);

  // Nostalgic uplifting arpeggio phrase
  const notes = [
    { f: 587.33, t: 0.04, d: 0.55, g: 0.62 }, // D5
    { f: 739.99, t: 0.24, d: 0.55, g: 0.60 }, // F#5
    { f: 880.0, t: 0.44, d: 0.65, g: 0.66 }, // A5
    { f: 1174.66, t: 0.68, d: 0.82, g: 0.70 }, // D6
    { f: 987.77, t: 1.04, d: 0.62, g: 0.58 }, // B5
    { f: 880.0, t: 1.28, d: 0.92, g: 0.62 }, // A5
    // Soft harmonic echo answer
    { f: 739.99, t: 1.66, d: 0.62, g: 0.40 }, // F#5
    { f: 587.33, t: 1.88, d: 0.82, g: 0.44 }, // D5
  ];

  for (const n of notes) {
    addWarmTone(raw, n.f, n.t, n.d, n.g, 0.28);
  }

  const withShimmer = addSoftFeedbackDelay(raw, 0.21, 0.24);
  // Subtle fade out over last 80ms so loop restarts smoothly
  const fadeLen = Math.floor(0.08 * SAMPLE_RATE);
  for (let i = 0; i < fadeLen; i += 1) {
    const idx = withShimmer.length - 1 - i;
    if (idx >= 0) withShimmer[idx] *= i / fadeLen;
  }
  return normalize(withShimmer, 0.88);
}

// 2. Relay Signature Notification Chime (~0.38s crisp 2-note liquid bubble chime: G5 -> C6)
function generateNotificationChime() {
  const totalSec = 0.38;
  const raw = new Float32Array(Math.floor(totalSec * SAMPLE_RATE));

  addWarmTone(raw, 783.99, 0.01, 0.19, 0.75, 0.14); // G5
  addWarmTone(raw, 1046.5, 0.10, 0.27, 0.90, 0.12); // C6

  const withAir = addSoftFeedbackDelay(raw, 0.065, 0.18);
  const fadeLen = Math.floor(0.03 * SAMPLE_RATE);
  for (let i = 0; i < fadeLen; i += 1) {
    const idx = withAir.length - 1 - i;
    if (idx >= 0) withAir[idx] *= i / fadeLen;
  }
  return normalize(withAir, 0.86);
}

const callSamples = generateCallRingtone();
const notifSamples = generateNotificationChime();

writeWav(path.join(repoRoot, 'apps/web/public/sounds/relay-ringtone.wav'), callSamples);
writeWav(path.join(repoRoot, 'apps/web/public/sounds/relay-notification.wav'), notifSamples);
writeWav(path.join(repoRoot, 'apps/android/app/src/main/res/raw/relay_call_ringtone.wav'), callSamples);
writeWav(path.join(repoRoot, 'apps/android/app/src/main/res/raw/relay_notification.wav'), notifSamples);
