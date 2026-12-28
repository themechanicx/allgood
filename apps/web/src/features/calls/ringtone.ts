'use client';

const CALL_RINGTONE_URL = '/sounds/relay-ringtone.wav';
const NOTIFICATION_TONE_URL = '/sounds/relay-notification.wav';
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
        else if (localIdx > segSamples - fadeSamples) {
          env = Math.max(0, (segSamples - localIdx) / fadeSamples);
        }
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
let sharedCallEl: HTMLAudioElement | null = null;
let sharedNotifEl: HTMLAudioElement | null = null;
let sharedOutgoingEl: HTMLAudioElement | null = null;
let audioUnlocked = false;
let unlockListenerInstalled = false;
let lastNotifAt = 0;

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

function safeRewindAndPlay(el: HTMLAudioElement, volume: number): Promise<void> {
  try {
    el.volume = volume;
    if (el.readyState > 0) {
      el.currentTime = 0;
    }
    const p = el.play();
    return p && typeof p.then === 'function' ? p.catch(() => undefined) : Promise.resolve();
  } catch {
    return Promise.resolve();
  }
}

function getSharedCallAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedCallEl) {
    sharedCallEl = new Audio(CALL_RINGTONE_URL);
    sharedCallEl.preload = 'auto';
    sharedCallEl.loop = true;
  }
  return sharedCallEl;
}

function getSharedNotifAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedNotifEl) {
    sharedNotifEl = new Audio(NOTIFICATION_TONE_URL);
    sharedNotifEl.preload = 'auto';
  }
  return sharedNotifEl;
}

function getSharedOutgoingAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  const url = getOutgoingUrl();
  if (!url) return null;
  if (!sharedOutgoingEl) {
    sharedOutgoingEl = new Audio(url);
    sharedOutgoingEl.preload = 'auto';
  }
  return sharedOutgoingEl;
}

function unlockElementSilently(el: HTMLAudioElement | null): void {
  if (!el) return;
  const prevMuted = el.muted;
  const prevLoop = el.loop;
  try {
    el.muted = true;
    el.loop = false;
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        el.pause();
        if (el.readyState > 0) el.currentTime = 0;
        el.muted = prevMuted;
        el.loop = prevLoop;
      }).catch(() => {
        el.muted = prevMuted;
        el.loop = prevLoop;
      });
    } else {
      el.muted = prevMuted;
      el.loop = prevLoop;
    }
  } catch {
    el.muted = prevMuted;
    el.loop = prevLoop;
  }
}

function installGlobalAudioUnlocker(): void {
  if (unlockListenerInstalled || typeof window === 'undefined') return;
  unlockListenerInstalled = true;
  const onGesture = () => {
    if (audioUnlocked) return;
    audioUnlocked = true;
    primeCallAudio();
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
}

if (typeof window !== 'undefined') {
  installGlobalAudioUnlocker();
}

export function stopAllRingtones(): void {
  for (const stop of Array.from(activeStoppers)) {
    stop();
  }
}

export function primeCallAudio(): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  audioUnlocked = true;
  unlockElementSilently(getSharedCallAudio());
  unlockElementSilently(getSharedNotifAudio());
  unlockElementSilently(getSharedOutgoingAudio());
}

export function playOutgoingRingback(): () => void {
  const el = getSharedOutgoingAudio();
  if (!el) return () => undefined;

  let stopped = false;
  const trigger = () => {
    if (stopped) return;
    void safeRewindAndPlay(el, 0.22);
  };

  trigger();
  const timer = setInterval(trigger, 3200);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    activeStoppers.delete(stop);
    clearInterval(timer);
    try {
      el.pause();
      if (el.readyState > 0) el.currentTime = 0;
    } catch {
      // Ignore teardown errors.
    }
  };

  activeStoppers.add(stop);
  return stop;
}

export function playIncomingRingtone(): () => void {
  const el = getSharedCallAudio();
  let stopped = false;

  const vibrateOnce = () => {
    if (stopped) return;
    try {
      navigator.vibrate?.([450, 220, 450]);
    } catch {
      // Ignore unsupported vibrate API.
    }
  };

  if (el) {
    el.loop = true;
    el.muted = false;
    void safeRewindAndPlay(el, 0.85);
  }
  vibrateOnce();
  const vibTimer = setInterval(vibrateOnce, 2200);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    activeStoppers.delete(stop);
    clearInterval(vibTimer);
    try {
      navigator.vibrate?.(0);
    } catch {
      // Ignore.
    }
    if (el) {
      try {
        el.pause();
        if (el.readyState > 0) el.currentTime = 0;
      } catch {
        // Ignore teardown errors.
      }
    }
  };

  activeStoppers.add(stop);
  return stop;
}

export function playMessageNotificationTone(): void {
  const now = Date.now();
  if (now - lastNotifAt < 1200) return;
  lastNotifAt = now;
  const el = getSharedNotifAudio();
  if (!el) return;
  el.loop = false;
  el.muted = false;
  void safeRewindAndPlay(el, 0.72);
}

export function previewCallRingtone(): () => void {
  stopAllRingtones();
  const el = getSharedCallAudio();
  if (!el) return () => undefined;
  let stopped = false;
  el.loop = false;
  el.muted = false;
  void safeRewindAndPlay(el, 0.85);

  const timer = setTimeout(() => {
    stop();
  }, 2900);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    activeStoppers.delete(stop);
    clearTimeout(timer);
    try {
      el.pause();
      if (el.readyState > 0) el.currentTime = 0;
    } catch {
      // Ignore.
    }
  };
  activeStoppers.add(stop);
  return stop;
}

export function previewNotificationTone(): void {
  const el = getSharedNotifAudio();
  if (!el) return;
  el.loop = false;
  el.muted = false;
  void safeRewindAndPlay(el, 0.82);
}
