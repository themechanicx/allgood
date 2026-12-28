'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { cn } from '@/lib/utils';

interface VoicePlayerProps {
  url: string;
  durationSec?: number;
  isOwn: boolean;
}

const SPEEDS = [1, 1.5, 2] as const;

function formatSec(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function VoicePlayer({ url, durationSec = 0, isOwn }: VoicePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationSec);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (durationSec > 0 && duration === 0) setDuration(durationSec);
  }, [durationSec, duration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = SPEEDS[speedIdx]!;
  }, [speedIdx]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !url) return;
    if (playing) {
      audio.pause();
    } else {
      setErrorMsg(null);
      void audio.play().catch(() => {
        setPlaying(false);
        setErrorMsg('Cannot play audio');
      });
    }
  };

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="flex min-w-[210px] max-w-[280px] items-center gap-2.5 py-0.5">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onError={() => {
          setPlaying(false);
          setErrorMsg('Audio unavailable');
        }}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          isOwn
            ? 'bg-white/20 text-bubble-out-foreground hover:bg-white/30'
            : 'bg-primary text-primary-foreground hover:bg-primary-hover',
        )}
      >
        {playing ? (
          <Pause className="size-4 fill-current" aria-hidden="true" />
        ) : (
          <Play className="size-4 translate-x-[1px] fill-current" aria-hidden="true" />
        )}
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div
          className={cn(
            'relative h-1.5 w-full overflow-hidden rounded-full',
            isOwn ? 'bg-white/25' : 'bg-muted',
          )}
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-100',
              isOwn ? 'bg-white' : 'bg-primary',
            )}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div
          className={cn(
            'flex items-center justify-between text-[0.6875rem] tabular-nums',
            isOwn ? 'text-bubble-out-foreground/85' : 'text-muted-foreground',
          )}
        >
          <span>{errorMsg ?? formatSec(playing || currentTime > 0 ? currentTime : duration)}</span>
          <button
            type="button"
            onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
            aria-label="Toggle playback speed"
            className={cn(
              'rounded px-1 font-medium transition-colors',
              isOwn ? 'hover:bg-white/15' : 'hover:bg-accent',
            )}
          >
            {SPEEDS[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
}
