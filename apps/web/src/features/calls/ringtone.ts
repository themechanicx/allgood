'use client';

type AudioContextCtor = typeof AudioContext;

function createAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor: AudioContextCtor | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freqs: number[],
  startOffsetSec: number,
  durationSec: number,
  volume: number,
): void {
  const now = ctx.currentTime + startOffsetSec;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.02);
  gain.gain.setValueAtTime(volume, now + Math.max(0.03, durationSec - 0.05));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  gain.connect(ctx.destination);

  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}

function startLoop(playCycle: (ctx: AudioContext) => void, intervalMs: number): () => void {
  const ctx = createAudioContext();
  if (!ctx) return () => undefined;

  let stopped = false;
  const run = () => {
    if (stopped) return;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      playCycle(ctx);
    } catch {
      // Ignore autoplay or audio output errors.
    }
  };

  run();
  const timer = setInterval(run, intervalMs);

  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    try {
      void ctx.close().catch(() => undefined);
    } catch {
      // Ignore close errors.
    }
  };
}

export function playOutgoingRingback(): () => void {
  return startLoop((ctx) => {
    playTone(ctx, [440, 480], 0, 0.8, 0.03);
  }, 3200);
}

export function playIncomingRingtone(): () => void {
  return startLoop((ctx) => {
    playTone(ctx, [587.33], 0, 0.22, 0.05);
    playTone(ctx, [880], 0.26, 0.34, 0.05);
  }, 2400);
}
