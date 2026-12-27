'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  PenTool,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { ChatAvatar } from '@/features/chat/ChatAvatar';
import { useAuth } from '@/stores/auth';
import { cn } from '@/lib/utils';
import { CallCollabPanel } from './CallCollabPanel';
import { useCallStore } from './useCallStore';
import { callManager } from './webrtc';

function VideoTile({
  name,
  seed,
  avatarUrl,
  stream,
  muted,
  mirror,
  videoEnabled,
}: {
  name: string;
  seed: string;
  avatarUrl?: string | null;
  stream: MediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  videoEnabled: boolean;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);

  const showVideo = Boolean(stream && videoEnabled && stream.getVideoTracks().length > 0);

  return (
    <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#141f25]">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        className={cn(
          'h-full w-full object-cover',
          mirror && 'scale-x-[-1]',
          !showVideo && 'hidden',
        )}
      />
      {!showVideo ? (
        <ChatAvatar name={name} seed={seed} avatarUrl={avatarUrl} size="lg" />
      ) : null}
      <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
        {name}
      </span>
    </div>
  );
}

export function CallOverlay() {
  const me = useAuth((s) => s.user);
  const activeCall = useCallStore((s) => s.activeCall);
  const localStream = useCallStore((s) => s.localStream);
  const remoteStreams = useCallStore((s) => s.remoteStreams);
  const mediaState = useCallStore((s) => s.mediaState);
  const minimized = useCallStore((s) => s.minimized);
  const collabOpen = useCallStore((s) => s.collabOpen);
  const statusText = useCallStore((s) => s.statusText);
  const setMinimized = useCallStore((s) => s.setMinimized);
  const setCollabOpen = useCallStore((s) => s.setCollabOpen);

  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!activeCall?.connectedAt) {
      setElapsed(0);
      return;
    }
    const start = Date.parse(activeCall.connectedAt);
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeCall?.connectedAt]);

  if (!activeCall) return null;

  const timerLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const peers = activeCall.participants.filter((p) => p.userId !== me?.id);
  const totalTiles = 1 + peers.length;

  if (minimized) {
    return (
      <div className="fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-[#0f171c]/95 px-4 py-2 text-xs text-white shadow-xl backdrop-blur">
        <span className="size-2 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
        <span className="font-medium tabular-nums">
          {activeCall.connectedAt ? timerLabel : statusText || 'Calling…'}
        </span>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          aria-label="Expand call"
          className="rounded-full p-1 hover:bg-white/10"
        >
          <Maximize2 className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => callManager.endCall()}
          aria-label="End call"
          className="rounded-full bg-red-600 p-1 hover:bg-red-500"
        >
          <PhoneOff className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Active call"
      className="fixed inset-0 z-50 flex flex-col bg-[#0b1114] text-white"
    >
      <div className="flex h-13 shrink-0 items-center justify-between border-b border-white/10 px-4">
        <div className="flex items-center gap-2 text-sm">
          <span className="size-2 rounded-full bg-emerald-400" aria-hidden="true" />
          <span className="font-semibold">
            {activeCall.kind === 'video' ? 'Video call' : 'Voice call'}
          </span>
          <span className="text-xs text-white/65 tabular-nums">
            · {activeCall.connectedAt ? timerLabel : statusText || 'Calling…'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Minimize call"
          className="inline-flex size-9 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
        >
          <Minimize2 className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          <div
            className={cn(
              'grid w-full max-w-5xl gap-3',
              totalTiles === 1
                ? 'max-w-xl grid-cols-1'
                : totalTiles === 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-2',
            )}
          >
            <VideoTile
              name={`${me?.name ?? 'You'} (You)`}
              seed={me?.id ?? 'me'}
              avatarUrl={me?.avatarUrl}
              stream={localStream}
              muted
              mirror={!mediaState.screenSharing}
              videoEnabled={mediaState.videoEnabled || mediaState.screenSharing}
            />
            {peers.map((peer) => (
              <VideoTile
                key={peer.userId}
                name={peer.name}
                seed={peer.userId}
                avatarUrl={peer.avatarUrl}
                stream={remoteStreams[peer.userId] ?? null}
                videoEnabled={peer.mediaState.videoEnabled || peer.mediaState.screenSharing}
              />
            ))}
          </div>
        </div>

        {collabOpen ? (
          <div className="h-[46%] w-full shrink-0 md:h-full md:max-w-md">
            <CallCollabPanel conversationId={activeCall.conversationId} />
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center justify-center gap-2.5 border-t border-white/10 bg-[#0d151a] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={() => callManager.toggleAudio()}
          aria-label={mediaState.audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-full transition-colors',
            mediaState.audioEnabled ? 'bg-white/12 hover:bg-white/20' : 'bg-red-600 hover:bg-red-500',
          )}
        >
          {mediaState.audioEnabled ? <Mic className="size-5" aria-hidden="true" /> : <MicOff className="size-5" aria-hidden="true" />}
        </button>

        <button
          type="button"
          onClick={() => callManager.toggleVideo()}
          aria-label={mediaState.videoEnabled ? 'Turn off camera' : 'Turn on camera'}
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-full transition-colors',
            mediaState.videoEnabled ? 'bg-white/12 hover:bg-white/20' : 'bg-red-600 hover:bg-red-500',
          )}
        >
          {mediaState.videoEnabled ? <Video className="size-5" aria-hidden="true" /> : <VideoOff className="size-5" aria-hidden="true" />}
        </button>

        <button
          type="button"
          onClick={() => void callManager.toggleScreenShare()}
          aria-label="Share screen"
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-full transition-colors',
            mediaState.screenSharing ? 'bg-primary text-primary-foreground' : 'bg-white/12 hover:bg-white/20',
          )}
        >
          <MonitorUp className="size-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setCollabOpen(!collabOpen)}
          aria-label="Whiteboard and code pad"
          title="Whiteboard & Code Pad"
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-full transition-colors',
            collabOpen ? 'bg-primary text-primary-foreground' : 'bg-white/12 hover:bg-white/20',
          )}
        >
          <PenTool className="size-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => callManager.endCall()}
          aria-label="End call"
          className="ml-2 inline-flex h-11 items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-medium text-white transition-colors hover:bg-red-500"
        >
          <PhoneOff className="size-4.5" aria-hidden="true" />
          <span className="hidden sm:inline">End</span>
        </button>
      </div>
    </div>
  );
}
