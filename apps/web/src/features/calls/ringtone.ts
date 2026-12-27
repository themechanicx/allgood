'use client';

const SAMPLE_RATE = 8000;

interface ToneSegment {
  freqs: number[];
  startSec: number;
  durationSec: number;
  amplitude: number;
}

function encodeWavBlobUrl(totalSec: number, segments: ToneSegment[]): string {
  const numSamples = Math.max(1, Math.floor(totalSec * SAMPLE_RATE));
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  const fadeSamples = Math.floor(0.02 * SAMPLE_RATE);
  for (let i = 0; i < numSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    let sample = 0;
    for (const seg of segments) {
      const localT = t - seg.startSec;
      if (localT < 0 || localT >= seg.durationSec) continue;
      const segSamples = Math.floor(seg.durationSec * SAMPLE_RATE);
      const localIdx = Math.floor(localT * SAMPLE_RATE);
      let env = 1;
      if (fadeSamples > 0) {
        if (localIdx < fadeSamples) env = localIdx / fadeSamples;
        else if (localIdx > segSamples - fadeSamples) env = Math.max(0, (segSamples - localIdx) / fadeSamples);
      }
      let wave = 0;
      for (const freq of seg.freqs) {
        wave += Math.sin(2 * Math.PI * freq * t);
      }
      sample += (wave / seg.freqs.length) * seg.amplitude * env;
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

let outgoingUrl: string | null = null;
let incomingUrl: string | null = null;
let silentUrl: string | null = null;

const activeStoppers = new Set<() => void>();

function getOutgoingUrl(): string | null {
  if (typeof window === 'undefined' || typeof URL?.createObjectURL !== 'function') return null;
  if (!outgoingUrl) {
    outgoingUrl = encodeWavBlobUrl(0.75, [
      { freqs: [440, 480], startSec: 0, durationSec: 0.75, amplitude: 0.6 },
    ]);
  }
  return outgoingUrl;
}

function getIncomingUrl(): string | null {
  if (typeof window === 'undefined' || typeof URL?.createObjectURL !== 'function') return null;
  if (!incomingUrl) {
    incomingUrl = encodeWavBlobUrl(0.6, [
      { freqs: [587.33], startSec: 0, durationSec: 0.22, amplitude: 0.7 },
      { freqs: [880], startSec: 0.26, durationSec: 0.34, amplitude: 0.7 },
    ]);
  }
  return incomingUrl;
}

function getSilentUrl(): string | null {
  if (typeof window === 'undefined' || typeof URL?.createObjectURL !== 'function') return null;
  if (!silentUrl) {
    silentUrl = encodeWavBlobUrl(0.01, []);
  }
  return silentUrl;
}

function startAudioLoop(getUrl: () => string | null, volume: number, intervalMs: number): () => void {
  const url = getUrl();
  if (!url || typeof Audio === 'undefined') return () => undefined;

  let stopped = false;
  let audio: HTMLAudioElement | null = null;
  try {
    audio = new Audio(url);
    audio.volume = volume;
    audio.preload = 'auto';
  } catch {
    return () => undefined;
  }

  const trigger = () => {
    if (stopped || !audio) return;
    try {
      audio.currentTime = 0;
      void audio.play().catch(() => undefined);
    } catch {
      // Ignore autoplay or playback errors.
    }
  };

  trigger();
  const timer = setInterval(trigger, intervalMs);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    activeStoppers.delete(stop);
    clearInterval(timer);
    if (audio) {
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Ignore teardown errors.
      }
      audio = null;
    }
  };

  activeStoppers.add(stop);
  return stop;
}

export function stopAllRingtones(): void {
  for (const stop of Array.from(activeStoppers)) {
    stop();
  }
}

export function primeCallAudio(): void {
  const url = getSilentUrl();
  if (!url || typeof Audio === 'undefined') return;
  try {
    const el = new Audio(url);
    el.volume = 0;
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        el.pause();
        el.removeAttribute('src');
      }).catch(() => undefined);
    }
  } catch {
    // Ignore autoplay restrictions.
  }
}

export function playOutgoingRingback(): () => void {
  return startAudioLoop(getOutgoingUrl, 0.2, 3200);
}

export function playIncomingRingtone(): () => void {
  return startAudioLoop(getIncomingUrl, 0.35, 2400);
}
