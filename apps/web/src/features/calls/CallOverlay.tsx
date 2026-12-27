'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  PenTool,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { ChatAvatar } from '@/features/chat/ChatAvatar';
import { useAuth } from '@/stores/auth';
import { cn } from '@/lib/utils';
import { CallCollabPanel } from './CallCollabPanel';
import { playOutgoingRingback } from './ringtone';
import { useCallStore } from './useCallStore';
import { callManager } from './webrtc';

function RemoteAudio({
  peerId,
  stream,
  retryNonce,
  onBlockedChange,
}: {
  peerId: string;
  stream: MediaStream;
  retryNonce: number;
  onBlockedChange: (peerId: string, blocked: boolean) => void;
}) {
  const ref = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const audioTracks = stream.getAudioTracks();
    const audioOnly = audioTracks.length > 0 ? new MediaStream(audioTracks) : null;
    el.srcObject = audioOnly;
    if (!audioOnly) {
      onBlockedChange(peerId, false);
      return;
    }
    el.play()
      .then(() => {
        onBlockedChange(peerId, false);
      })
      .catch(() => {
        onBlockedChange(peerId, true);
      });
  }, [peerId, stream, retryNonce, onBlockedChange]);

  return (
    <audio
      ref={ref}
      autoPlay
      playsInline
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 opacity-0"
    />
  );
}

function VideoTile({
  name,
  seed,
  avatarUrl,
  stream,
  mirror,
  videoEnabled,
  audioMuted,
  isGroup,
  compact,
}: {
  name: string;
  seed: string;
  avatarUrl?: string | null;
  stream: MediaStream | null;
  mirror?: boolean;
  videoEnabled: boolean;
  audioMuted?: boolean;
  isGroup?: boolean;
  compact?: boolean;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const videoTracks = stream?.getVideoTracks() ?? [];
    const videoOnly = videoTracks.length > 0 ? new MediaStream(videoTracks) : null;
    el.muted = true;
    el.defaultMuted = true;
    el.volume = 0;
    el.srcObject = videoOnly;
    if (videoOnly) {
      void el.play().catch(() => undefined);
    }
  }, [stream]);

  const showVideo = Boolean(stream && videoEnabled && stream.getVideoTracks().length > 0);

  return (
    <div
      className={cn(
        'relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#141f25]',
        compact && 'shadow-xl ring-1 ring-white/15',
      )}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={cn(
          'h-full w-full object-cover',
          mirror && 'scale-x-[-1]',
          !showVideo && 'hidden',
        )}
      />
      {!showVideo ? (
        <ChatAvatar
          name={name}
          seed={seed}
          avatarUrl={avatarUrl}
          isGroup={isGroup}
          size={compact ? 'md' : 'lg'}
        />
      ) : null}
      <span className="absolute bottom-2 left-2 inline-flex max-w-[85%] items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
        <span className="truncate">{name}</span>
        {audioMuted ? <MicOff className="size-3 shrink-0 text-red-300" aria-label="Muted" /> : null}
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
  const [blockedPeers, setBlockedPeers] = useState<Record<string, boolean>>({});
  const [audioRetryNonce, setAudioRetryNonce] = useState(0);

  const handleBlockedChange = useCallback((peerId: string, blocked: boolean) => {
    setBlockedPeers((prev) => {
      if (Boolean(prev[peerId]) === blocked) return prev;
      const next = { ...prev };
      if (blocked) next[peerId] = true;
      else delete next[peerId];
      return next;
    });
  }, []);

  useEffect(() => {
    setBlockedPeers((prev) => {
      const activeIds = new Set(Object.keys(remoteStreams));
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [id, flag] of Object.entries(prev)) {
        if (flag && activeIds.has(id)) next[id] = true;
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [remoteStreams]);

  const peers = activeCall ? activeCall.participants.filter((p) => p.userId !== me?.id) : [];
  const ringingTargets = activeCall?.ringingTargets ?? [];
  const isGroup = activeCall?.conversationType === 'group';
  const primaryTarget = ringingTargets[0] ?? null;
  const isRinging = Boolean(activeCall && !activeCall.connectedAt && peers.length === 0);
  const anyTargetOnline = ringingTargets.length === 0 || ringingTargets.some((t) => t.online);
  const anyAudioBlocked = Object.values(blockedPeers).some(Boolean);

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

  useEffect(() => {
    if (!isRinging || !anyTargetOnline) return;
    return playOutgoingRingback();
  }, [isRinging, anyTargetOnline, activeCall?.callId]);

  if (!activeCall) return null;

  const timerLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const callTitle = isGroup
    ? activeCall.conversationName?.trim() || 'Group call'
    : peers[0]?.name ||
      primaryTarget?.name ||
      activeCall.conversationName?.trim() ||
      (activeCall.kind === 'video' ? 'Video call' : 'Voice call');
  const statusLabel = activeCall.connectedAt
    ? timerLabel
    : statusText || (anyTargetOnline ? 'Ringing…' : 'Offline');
  const totalTiles = 1 + peers.length;
  const showSelfPip =
    isRinging &&
    Boolean(
      localStream &&
        (mediaState.videoEnabled || mediaState.screenSharing) &&
        localStream.getVideoTracks().length > 0,
    );

  const remoteAudioNodes = Object.entries(remoteStreams).map(([peerId, stream]) => (
    <RemoteAudio
      key={peerId}
      peerId={peerId}
      stream={stream}
      retryNonce={audioRetryNonce}
      onBlockedChange={handleBlockedChange}
    />
  ));

  if (minimized) {
    return (
      <>
        {remoteAudioNodes}
        <div className="fixed top-3 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-[#0f171c]/95 px-4 py-2 text-xs text-white shadow-xl backdrop-blur">
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              activeCall.connectedAt || anyTargetOnline
                ? 'animate-pulse bg-emerald-400'
                : 'bg-amber-400',
            )}
            aria-hidden="true"
          />
          <span className="truncate font-medium">{callTitle}</span>
          <span className="shrink-0 text-white/70 tabular-nums">{statusLabel}</span>
          {anyAudioBlocked ? (
            <button
              type="button"
              onClick={() => setAudioRetryNonce((n) => n + 1)}
              aria-label="Enable call audio"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-500"
            >
              <Volume2 className="size-3" aria-hidden="true" />
              Audio
            </button>
          ) : null}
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
      </>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Active call"
      className="fixed inset-0 z-50 flex flex-col bg-[#0b1114] text-white"
    >
      {remoteAudioNodes}

      <div className="flex h-13 shrink-0 items-center justify-between border-b border-white/10 px-4">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              activeCall.connectedAt || anyTargetOnline ? 'bg-emerald-400' : 'bg-amber-400',
            )}
            aria-hidden="true"
          />
          <span className="truncate font-semibold">{callTitle}</span>
          <span className="hidden shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/80 sm:inline">
            {activeCall.kind === 'video' ? 'Video' : 'Voice'}
          </span>
          <span className="shrink-0 text-xs text-white/65 tabular-nums">· {statusLabel}</span>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Minimize call"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
        >
          <Minimize2 className="size-4" aria-hidden="true" />
        </button>
      </div>

      {anyAudioBlocked ? (
        <div className="flex shrink-0 justify-center px-4 pt-3">
          <button
            type="button"
            onClick={() => setAudioRetryNonce((n) => n + 1)}
            className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-emerald-500"
          >
            <Volume2 className="size-4" aria-hidden="true" />
            Tap to enable call audio
          </button>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
          {isRinging ? (
            <div className="flex w-full max-w-md flex-col items-center text-center">
              <div className="relative mb-5 flex items-center justify-center">
                {anyTargetOnline ? (
                  <span
                    className="absolute size-28 animate-ping rounded-full bg-emerald-400/20"
                    aria-hidden="true"
                  />
                ) : null}
                <div
                  className={cn(
                    'relative rounded-full p-1 ring-2',
                    anyTargetOnline ? 'ring-emerald-400/70' : 'ring-white/20',
                  )}
                >
                  <ChatAvatar
                    name={callTitle}
                    seed={isGroup ? activeCall.conversationId : (primaryTarget?.userId ?? activeCall.callId)}
                    avatarUrl={isGroup ? null : primaryTarget?.avatarUrl}
                    isGroup={isGroup}
                    size="lg"
                  />
                </div>
              </div>

              <h2 className="text-xl font-semibold tracking-tight text-white">{callTitle}</h2>
              <p className="mt-1.5 flex items-center gap-1.5 text-sm text-white/75">
                {activeCall.kind === 'video' ? (
                  <Video className="size-4 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Phone className="size-4 text-emerald-400" aria-hidden="true" />
                )}
                {anyTargetOnline
                  ? `Calling ${callTitle}…`
                  : `${callTitle} appears offline`}
              </p>
              {!anyTargetOnline ? (
                <p className="mt-2 max-w-xs text-xs text-white/55">
                  They&apos;ll see the incoming call once they open Relay.
                </p>
              ) : null}
            </div>
          ) : (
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
              {peers.map((peer) => (
                <VideoTile
                  key={peer.userId}
                  name={peer.name}
                  seed={peer.userId}
                  avatarUrl={peer.avatarUrl}
                  stream={remoteStreams[peer.userId] ?? null}
                  videoEnabled={peer.mediaState.videoEnabled || peer.mediaState.screenSharing}
                  audioMuted={!peer.mediaState.audioEnabled}
                />
              ))}
              <VideoTile
                name="You"
                seed={me?.id ?? 'me'}
                avatarUrl={me?.avatarUrl}
                stream={localStream}
                mirror={!mediaState.screenSharing}
                videoEnabled={mediaState.videoEnabled || mediaState.screenSharing}
                audioMuted={!mediaState.audioEnabled}
              />
            </div>
          )}

          {showSelfPip ? (
            <div className="absolute right-4 bottom-4 w-32 sm:w-44">
              <VideoTile
                name="You"
                seed={me?.id ?? 'me'}
                avatarUrl={me?.avatarUrl}
                stream={localStream}
                mirror={!mediaState.screenSharing}
                videoEnabled={mediaState.videoEnabled || mediaState.screenSharing}
                audioMuted={!mediaState.audioEnabled}
                compact
              />
            </div>
          ) : null}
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
