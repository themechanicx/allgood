'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  analyzeScamText,
  LIVE_DUB_LANGUAGES,
  type PublicUser,
  type ScamAnalysisResult,
} from '@chat/shared';
import {
  ChevronDown,
  CircleDot,
  Hand,
  Languages,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  PenTool,
  Phone,
  PhoneOff,
  Send,
  Settings2,
  ShieldAlert,
  Signal,
  Smile,
  SwitchCamera,
  Video,
  VideoOff,
  Volume1,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import {
  primeSpeechSynthesis,
  speakTranslated,
  stopSpeakingTranslated,
  translateText,
} from '@/lib/translate';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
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
  outputDeviceId,
  muted,
  retryNonce,
  onBlockedChange,
}: {
  peerId: string;
  stream: MediaStream;
  outputDeviceId?: string;
  muted?: boolean;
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

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      outputDeviceId &&
      'setSinkId' in el &&
      typeof (el as { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function'
    ) {
      void (el as { setSinkId: (id: string) => Promise<void> })
        .setSinkId(outputDeviceId)
        .catch(() => undefined);
    }
    try {
      el.volume = muted ? 0.35 : 1;
    } catch {
      // Ignore read-only volume on iOS Safari.
    }
  }, [outputDeviceId, muted]);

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

function VideoSurface({
  name,
  seed,
  avatarUrl,
  stream,
  mirror,
  isScreenShare,
  videoEnabled,
  audioMuted,
  speaking,
  isGroup,
  variant = 'tile',
  onFlipCamera,
}: {
  name: string;
  seed: string;
  avatarUrl?: string | null;
  stream: MediaStream | null;
  mirror?: boolean;
  isScreenShare?: boolean;
  videoEnabled: boolean;
  audioMuted?: boolean;
  speaking?: boolean;
  isGroup?: boolean;
  variant?: 'stage' | 'pip' | 'tile';
  onFlipCamera?: () => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const showVideo = Boolean(stream && videoEnabled && stream.getVideoTracks().length > 0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const videoTracks = stream?.getVideoTracks() ?? [];
    const videoOnly = videoTracks.length > 0 ? new MediaStream(videoTracks) : null;
    el.muted = true;
    el.defaultMuted = true;
    el.volume = 0;
    el.srcObject = videoOnly;
    if (videoOnly && showVideo) {
      void el.play().catch(() => undefined);
    }
  }, [stream, showVideo]);

  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden bg-[#111b21]',
        variant === 'stage' && 'h-full w-full',
        variant === 'tile' &&
          'h-full min-h-[160px] w-full rounded-2xl border bg-[#182229] transition-shadow',
        variant === 'tile' &&
          (speaking ? 'border-emerald-400 ring-2 ring-emerald-400/70' : 'border-white/10'),
        variant === 'pip' &&
          'aspect-[3/4] w-full rounded-2xl border bg-[#182229] shadow-2xl',
        variant === 'pip' && (speaking ? 'border-emerald-400 ring-2 ring-emerald-400/70' : 'border-white/20'),
      )}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={cn(
          'h-full w-full',
          isScreenShare ? 'bg-black object-contain' : 'object-cover',
          mirror && !isScreenShare && 'scale-x-[-1]',
          !showVideo && 'pointer-events-none opacity-0',
        )}
      />
      {!showVideo ? (
        <div className="flex flex-col items-center gap-2">
          <div
            className={cn(
              'rounded-full p-1',
              speaking && 'ring-2 ring-emerald-400/70',
            )}
          >
            <ChatAvatar
              name={name}
              seed={seed}
              avatarUrl={avatarUrl}
              isGroup={isGroup}
              size={variant === 'stage' ? 'xl' : variant === 'pip' ? 'md' : 'lg'}
            />
          </div>
          {variant === 'stage' && audioMuted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-xs font-medium text-white/90">
              <MicOff className="size-3 text-red-300" aria-hidden="true" />
              Muted
            </span>
          ) : null}
        </div>
      ) : null}

      {variant === 'pip' && onFlipCamera ? (
        <button
          type="button"
          onClick={onFlipCamera}
          aria-label="Flip camera"
          className="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
        >
          <SwitchCamera className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}

      {variant !== 'stage' ? (
        <span className="absolute bottom-2 left-2 inline-flex max-w-[82%] items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
          <span className="truncate">{name}</span>
          {audioMuted ? <MicOff className="size-3 shrink-0 text-red-300" aria-label="Muted" /> : null}
        </span>
      ) : audioMuted ? (
        <span className="absolute bottom-28 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">
          <MicOff className="size-3.5 text-red-300" aria-hidden="true" />
          {name} is muted
        </span>
      ) : null}
    </div>
  );
}

const CALL_WALLPAPER_STYLE = {
  backgroundImage:
    'radial-gradient(circle at 50% 28%, rgba(37, 211, 102, 0.14), transparent 52%), radial-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px)',
  backgroundSize: '100% 100%, 24px 24px',
};

export function CallOverlay() {
  const me = useAuth((s) => s.user);
  const activeCall = useCallStore((s) => s.activeCall);
  const localStream = useCallStore((s) => s.localStream);
  const remoteStreams = useCallStore((s) => s.remoteStreams);
  const mediaState = useCallStore((s) => s.mediaState);
  const facingMode = useCallStore((s) => s.facingMode);
  const minimized = useCallStore((s) => s.minimized);
  const collabOpen = useCallStore((s) => s.collabOpen);
  const floatingReactions = useCallStore((s) => s.floatingReactions);
  const raisedHands = useCallStore((s) => s.raisedHands);
  const captions = useCallStore((s) => s.captions);
  const updateCaptionTranslation = useCallStore((s) => s.updateCaptionTranslation);
  const statusText = useCallStore((s) => s.statusText);
  const mediaError = useCallStore((s) => s.mediaError);
  const setMinimized = useCallStore((s) => s.setMinimized);
  const setCollabOpen = useCallStore((s) => s.setCollabOpen);

  const [elapsed, setElapsed] = useState(0);
  const [blockedPeers, setBlockedPeers] = useState<Record<string, boolean>>({});
  const [audioRetryNonce, setAudioRetryNonce] = useState(0);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [networkQuality, setNetworkQuality] = useState<'good' | 'fair' | 'poor'>('good');
  const [moreOpen, setMoreOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState('');
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [outputDeviceId, setOutputDeviceId] = useState('');
  const [recording, setRecording] = useState(false);
  const [videoFilter, setVideoFilter] = useState<'none' | 'low-light' | 'warm' | 'bw' | 'soft-blur'>('none');
  const [noiseSuppressed, setNoiseSuppressed] = useState(true);
  const [consentOpen, setConsentOpen] = useState(false);
  const [liveDubOpen, setLiveDubOpen] = useState(false);
  const [liveDubActive, setLiveDubActive] = useState(false);
  const [speakLang, setSpeakLang] = useState('hi');
  const [targetLang, setTargetLang] = useState('en');
  const [dubAudioEnabled, setDubAudioEnabled] = useState(true);
  const [dubStatus, setDubStatus] = useState<'idle' | 'listening' | 'native' | 'manual' | 'error'>('idle');
  const [dubError, setDubError] = useState('');
  const [dubDraft, setDubDraft] = useState('');
  const [contactIds, setContactIds] = useState<Set<string> | null>(null);
  const [scamAlert, setScamAlert] = useState<ScamAnalysisResult | null>(null);
  const [scamAlertExcerpt, setScamAlertExcerpt] = useState('');
  const [guardianSent, setGuardianSent] = useState(false);
  const translatedIdsRef = useRef<Set<string>>(new Set());
  const dubRecogRef = useRef<{ stop: () => void } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);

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

  useEffect(() => {
    if (!activeCall) {
      setMoreOpen(false);
      setSpeakerOn(true);
      setLiveDubOpen(false);
      setLiveDubActive(false);
      setDubStatus('idle');
      setDubError('');
      setDubDraft('');
      setScamAlert(null);
      setScamAlertExcerpt('');
      setGuardianSent(false);
      translatedIdsRef.current.clear();
      stopSpeakingTranslated();
      try {
        dubRecogRef.current?.stop();
      } catch {
        // Ignore teardown errors.
      }
      dubRecogRef.current = null;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        recorderRef.current = null;
        setRecording(false);
        try {
          rec.stop();
        } catch {
          // Ignore teardown errors.
        }
      }
    }
  }, [activeCall]);

  const peers = activeCall ? activeCall.participants.filter((p) => p.userId !== me?.id) : [];
  const ringingTargets = activeCall?.ringingTargets ?? [];
  const isGroup = activeCall?.conversationType === 'group';
  const primaryTarget = ringingTargets[0] ?? null;
  const isRinging = Boolean(activeCall && !activeCall.connectedAt && peers.length === 0);
  const anyTargetOnline = ringingTargets.length === 0 || ringingTargets.some((t) => t.online);
  const anyAudioBlocked = Object.values(blockedPeers).some(Boolean);
  const peerId1to1 = !isGroup ? (peers[0]?.userId ?? primaryTarget?.userId ?? null) : null;
  const isUnknownCaller = Boolean(
    activeCall &&
      !isGroup &&
      !me?.isDemo &&
      peerId1to1 &&
      contactIds !== null &&
      !contactIds.has(peerId1to1),
  );
  const scamShieldEnabled = me?.privacy?.scamShieldEnabled ?? true;
  const blockUnknownScreenShare = me?.privacy?.blockUnknownScreenShare ?? true;

  // Lazily fetch saved contacts so Family Scam Shield can spot unknown 1:1 callers.
  useEffect(() => {
    if (!activeCall || me?.isDemo || me?.isGuest) {
      setContactIds(null);
      return;
    }
    let cancelled = false;
    void apiFetch<PublicUser[]>('/api/contacts')
      .then((list) => {
        if (!cancelled) setContactIds(new Set((list ?? []).map((u) => u.id)));
      })
      .catch(() => {
        if (!cancelled) setContactIds(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeCall?.callId, me?.isDemo, me?.isGuest]);

  // Run Web SpeechRecognition, Android/Desktop native speech bridge, or graceful manual Type-to-Dub.
  useEffect(() => {
    if (!activeCall || !liveDubActive) {
      try {
        dubRecogRef.current?.stop();
      } catch {
        // Ignore stop errors.
      }
      dubRecogRef.current = null;
      if (typeof window !== 'undefined') {
        window.RelayNative?.stopSpeechRecognition?.();
      }
      setDubStatus('idle');
      setDubError('');
      return;
    }

    const langMeta = LIVE_DUB_LANGUAGES.find((l) => l.code === speakLang);
    const bcp47 = langMeta?.bcp47 ?? 'en-US';
    let stopped = false;
    const isElectronDesktop =
      typeof navigator !== 'undefined' && navigator.userAgent.includes('AllGoodDesktop');

    const startNativeSpeechFallback = (): boolean => {
      if (typeof window === 'undefined' || !window.RelayNative?.startSpeechRecognition) {
        return false;
      }
      try {
        const available =
          typeof window.RelayNative.isSpeechRecognitionAvailable === 'function'
            ? window.RelayNative.isSpeechRecognitionAvailable()
            : true;
        if (!available) return false;
      } catch {
        return false;
      }
      const prevRes = window.__relayNativeSpeechResult;
      const prevErr = window.__relayNativeSpeechError;
      let nativeUtteranceId = `cap-n-${Date.now()}`;
      window.__relayNativeSpeechResult = (text: string, isFinal: boolean) => {
        if (stopped) return;
        const clean = String(text || '').trim();
        if (!clean) return;
        callManager.sendCollab('caption', {
          id: nativeUtteranceId,
          text: clean,
          lang: speakLang,
          isFinal: Boolean(isFinal),
        });
        if (isFinal) {
          nativeUtteranceId = `cap-n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        }
      };
      window.__relayNativeSpeechError = (errorCode: string) => {
        if (stopped) return;
        setDubStatus('manual');
        setDubError(`Mic speech (${errorCode}) unavailable — type below to dub live`);
      };
      setDubStatus('native');
      setDubError('');
      window.RelayNative.startSpeechRecognition(bcp47);
      dubRecogRef.current = {
        stop: () => {
          window.RelayNative?.stopSpeechRecognition?.();
          if (prevRes) window.__relayNativeSpeechResult = prevRes;
          else delete window.__relayNativeSpeechResult;
          if (prevErr) window.__relayNativeSpeechError = prevErr;
          else delete window.__relayNativeSpeechError;
        },
      };
      return true;
    };

    interface SrLike {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((ev: { resultIndex?: number; results: ArrayLike<ArrayLike<{ transcript?: string }> & { isFinal?: boolean }> }) => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SrLike;
      webkitSpeechRecognition?: new () => SrLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;

    // On Electron Desktop or WebViews without Web SpeechRecognition, prefer the native OS bridge directly.
    if (isElectronDesktop || !SR) {
      if (!startNativeSpeechFallback()) {
        setDubStatus('manual');
        setDubError('Mic speech capture unavailable here — type below to dub live');
      }
      return () => {
        stopped = true;
        try {
          dubRecogRef.current?.stop();
        } catch {
          // Ignore stop errors.
        }
        dubRecogRef.current = null;
      };
    }

    let fatalError = false;
    let restartCount = 0;
    let lastInterimAt = 0;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    const utteranceIds = new Map<number, string>();
    const sr = new SR();
    sr.lang = bcp47;
    sr.continuous = true;
    sr.interimResults = true;

    const fallBackToManual = (msg: string) => {
      fatalError = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      try {
        sr.stop();
      } catch {
        // Ignore stop errors.
      }
      if (!startNativeSpeechFallback()) {
        setDubStatus('manual');
        setDubError(msg);
      }
    };

    sr.onresult = (ev) => {
      restartCount = 0;
      const startIdx = ev.resultIndex ?? 0;
      for (let i = startIdx; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const text = res?.[0]?.transcript?.trim();
        if (!text) continue;
        const isFinal = Boolean(res?.isFinal);
        let id = utteranceIds.get(i);
        if (!id) {
          id = `cap-${Date.now()}-${i}`;
          utteranceIds.set(i, id);
        }
        const now = Date.now();
        if (!isFinal && now - lastInterimAt < 450) continue;
        if (!isFinal) lastInterimAt = now;
        callManager.sendCollab('caption', { id, text, lang: speakLang, isFinal });
        if (isFinal) utteranceIds.delete(i);
      }
    };
    sr.onerror = (ev) => {
      const code = String(ev?.error || '');
      if (
        code === 'network' ||
        code === 'service-not-allowed' ||
        code === 'not-allowed' ||
        code === 'audio-capture'
      ) {
        fallBackToManual('Mic speech service unavailable here — type below to dub live');
        return;
      }
      restartCount += 1;
      if (restartCount >= 5) {
        fallBackToManual('Mic capture paused — type below to dub live');
      }
    };
    sr.onend = () => {
      if (stopped || fatalError) return;
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (stopped || fatalError) return;
        try {
          sr.start();
        } catch {
          // Ignore restart race errors.
        }
      }, 400);
    };
    try {
      sr.start();
      dubRecogRef.current = sr;
      setDubStatus('listening');
      setDubError('');
    } catch {
      fallBackToManual('Mic speech unavailable here — type below to dub live');
    }
    return () => {
      stopped = true;
      fatalError = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      try {
        dubRecogRef.current?.stop();
      } catch {
        // Ignore stop errors.
      }
      dubRecogRef.current = null;
    };
  }, [activeCall, liveDubActive, speakLang]);

  // Translate all final captions automatically + run Family Scam Shield analysis on remote final captions.
  useEffect(() => {
    if (!activeCall || captions.length === 0) return;
    const tgtMeta = LIVE_DUB_LANGUAGES.find((l) => l.code === targetLang);

    for (const item of captions) {
      const isMine = item.fromUserId === me?.id;

      if (!isMine && scamShieldEnabled && item.isFinal) {
        const check = analyzeScamText(item.text);
        if (check.level === 'danger') {
          setScamAlert(check);
          setScamAlertExcerpt(item.text.slice(0, 180));
          if (!guardianSent && me?.guardianUserId && check.category) {
            setGuardianSent(true);
            void apiFetch('/api/safety/scam-alert', {
              method: 'POST',
              body: JSON.stringify({
                source: 'call',
                category: check.category,
                score: check.score,
                signals: check.signals,
                excerpt: item.text.slice(0, 180),
                suspectUserId: item.fromUserId,
                conversationId: activeCall.conversationId,
                callId: activeCall.callId,
              }),
            }).catch(() => undefined);
          }
        }
      }

      const dedupeKey = `${item.id}:${targetLang}`;
      if (!item.isFinal || translatedIdsRef.current.has(dedupeKey)) continue;
      const shouldTranslateSelf = isMine && (liveDubActive || liveDubOpen) && speakLang !== targetLang;
      const shouldTranslateRemote = !isMine && (liveDubActive || liveDubOpen || item.lang !== targetLang);
      if (!shouldTranslateSelf && !shouldTranslateRemote) continue;

      translatedIdsRef.current.add(dedupeKey);
      // Use auto-detect first; if unchanged and sender declared a different source language, retry with explicit source.
      void translateText(item.text, targetLang, 'auto').then(async (firstRes) => {
        let res = firstRes;
        if (
          !res.unavailable &&
          res.result.trim().toLowerCase() === item.text.trim().toLowerCase() &&
          item.lang &&
          item.lang !== 'auto' &&
          item.lang !== targetLang
        ) {
          const explicitRes = await translateText(item.text, targetLang, item.lang);
          if (!explicitRes.unavailable && explicitRes.result) {
            res = explicitRes;
          }
        }
        if (res.unavailable) {
          setDubError('Translation temporarily unreachable — retrying on next caption');
          return;
        }
        if (res.result) {
          setDubError((prev) => (prev.startsWith('Translation') ? '' : prev));
          updateCaptionTranslation(item.id, res.result, targetLang);
          if (
            !isMine &&
            (liveDubActive || liveDubOpen) &&
            dubAudioEnabled &&
            res.result !== item.text
          ) {
            speakTranslated(res.result, tgtMeta?.bcp47 ?? 'en-US');
          }
        }
      });
    }
  }, [
    activeCall,
    captions,
    dubAudioEnabled,
    guardianSent,
    liveDubActive,
    liveDubOpen,
    me?.guardianUserId,
    me?.id,
    scamShieldEnabled,
    speakLang,
    targetLang,
    updateCaptionTranslation,
  ]);
  const isVideoMode = Boolean(
    activeCall &&
      (activeCall.kind === 'video' ||
        mediaState.videoEnabled ||
        mediaState.screenSharing ||
        peers.some((p) => p.mediaState.videoEnabled || p.mediaState.screenSharing)),
  );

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

  useEffect(() => {
    if (!activeCall?.connectedAt) return;
    const timer = setInterval(() => {
      void callManager.getCallDiagnostics().then((diag) => {
        setActiveSpeakerId(diag.activeSpeakerId);
        setNetworkQuality(diag.networkQuality);
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [activeCall?.connectedAt]);

  useEffect(() => {
    if (!devicesOpen || !navigator.mediaDevices?.enumerateDevices) return;
    const curAudio = localStream?.getAudioTracks()[0]?.getSettings?.().deviceId ?? '';
    const curVideo = localStream?.getVideoTracks()[0]?.getSettings?.().deviceId ?? '';
    if (curAudio) setSelectedAudioDeviceId(curAudio);
    if (curVideo) setSelectedVideoDeviceId(curVideo);
    void navigator.mediaDevices
      .enumerateDevices()
      .then(setDevices)
      .catch(() => setDevices([]));
  }, [devicesOpen, localStream]);

  const stopCallRecording = () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const startCallRecording = () => {
    if (typeof MediaRecorder === 'undefined') {
      toast.error('Recording is not supported in this browser');
      return;
    }
    const tracks: MediaStreamTrack[] = [];
    if (localStream) tracks.push(...localStream.getTracks());
    for (const s of Object.values(remoteStreams)) {
      tracks.push(...s.getAudioTracks());
    }
    if (tracks.length === 0) {
      toast.error('No active media tracks to record');
      return;
    }
    try {
      const combined = new MediaStream(tracks);
      const rec = new MediaRecorder(combined);
      recordChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(recordChunksRef.current, { type: rec.mimeType || 'video/webm' });
        recordChunksRef.current = [];
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `allgood-call-${Date.now()}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        toast.success('Call recording downloaded');
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
      setConsentOpen(false);
      setMoreOpen(false);
      toast.info('Recording started with consent');
    } catch {
      toast.error('Could not start recording');
    }
  };

  const handleToggleSpeaker = () => {
    setSpeakerOn((v) => !v);
  };

  if (!activeCall) return null;

  const timerLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const callTitle = isGroup
    ? activeCall.conversationName?.trim() || 'Group call'
    : peers[0]?.name ||
      primaryTarget?.name ||
      activeCall.conversationName?.trim() ||
      (isVideoMode ? 'Video call' : 'Voice call');
  const statusLabel = activeCall.connectedAt
    ? timerLabel
    : statusText || (anyTargetOnline ? 'Ringing…' : 'Offline');
  const hasLocalVideo = Boolean(
    localStream &&
      (mediaState.videoEnabled || mediaState.screenSharing) &&
      localStream.getVideoTracks().length > 0,
  );
  const mirrorSelf = facingMode === 'user' && !mediaState.screenSharing;

  const remoteAudioNodes = Object.entries(remoteStreams).map(([peerId, stream]) => (
    <RemoteAudio
      key={peerId}
      peerId={peerId}
      stream={stream}
      outputDeviceId={outputDeviceId}
      muted={!speakerOn}
      retryNonce={audioRetryNonce}
      onBlockedChange={handleBlockedChange}
    />
  ));

  if (minimized) {
    return (
      <>
        {remoteAudioNodes}
        <div className="fixed top-3 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-[#111b21]/95 px-4 py-2 text-xs text-white shadow-2xl backdrop-blur-md">
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              activeCall.connectedAt || anyTargetOnline
                ? 'animate-pulse bg-[#25D366]'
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
              className="inline-flex items-center gap-1 rounded-full bg-[#25D366] px-2 py-0.5 text-[11px] font-semibold text-[#04241a]"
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
            className="rounded-full bg-[#ef233c] p-1.5 hover:bg-[#dc1d34]"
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
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#0b141a] text-white"
      style={!isVideoMode ? CALL_WALLPAPER_STYLE : undefined}
    >
      {remoteAudioNodes}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Main Call Stage */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Top Translucent Overlay Header */}
          <header
            className={cn(
              'pointer-events-auto z-30 flex shrink-0 items-center justify-between gap-2 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3',
              isVideoMode
                ? 'absolute inset-x-0 top-0 bg-gradient-to-b from-black/80 via-black/40 to-transparent pb-8'
                : 'relative',
            )}
          >
            <button
              type="button"
              onClick={() => setMinimized(true)}
              aria-label="Minimize call"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
            >
              <ChevronDown className="size-5" aria-hidden="true" />
            </button>

            <div className="flex min-w-0 flex-col items-center text-center">
              {isVideoMode ? (
                <h2 className="max-w-[60vw] truncate text-base font-semibold leading-tight text-white drop-shadow">
                  {callTitle}
                </h2>
              ) : null}
              <p className="mt-0.5 flex max-w-[70vw] items-center justify-center gap-1.5 text-[11px] font-medium text-white/80 drop-shadow">
                <Lock className="size-3 shrink-0 text-[#25D366]" aria-hidden="true" />
                <span className="truncate">End-to-end encrypted</span>
                <span className="shrink-0 text-white/75 tabular-nums">· {statusLabel}</span>
                {activeCall.connectedAt ? (
                  <span
                    title={`Network: ${networkQuality}`}
                    aria-label={`Network quality ${networkQuality}`}
                    className={cn(
                      'inline-flex shrink-0 items-center',
                      networkQuality === 'good'
                        ? 'text-emerald-400'
                        : networkQuality === 'fair'
                          ? 'text-amber-400'
                          : 'text-red-400',
                    )}
                  >
                    <Signal className="size-3" aria-hidden="true" />
                  </span>
                ) : null}
                {recording ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ef233c] px-1.5 py-0.5 text-[9px] font-bold text-white">
                    <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
                    REC
                  </span>
                ) : null}
                {Object.keys(raisedHands).length > 0 ? (
                  <span
                    aria-label="Hand raised"
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-400/90 px-1.5 py-0.5 text-[9px] font-bold text-[#111b21]"
                  >
                    ✋ {Object.keys(raisedHands).length}
                  </span>
                ) : null}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCollabOpen(!collabOpen)}
              aria-label="Whiteboard and code pad"
              title="Whiteboard & Code Pad"
              className={cn(
                'inline-flex size-10 shrink-0 items-center justify-center rounded-full backdrop-blur-sm transition-colors',
                collabOpen
                  ? 'bg-[#25D366] text-[#04241a]'
                  : 'bg-white/10 text-white hover:bg-white/20',
              )}
            >
              <PenTool className="size-4.5" aria-hidden="true" />
            </button>
          </header>

          {/* Autoplay / Media Permission Recovery Banners */}
          {(anyAudioBlocked || mediaError || !localStream || localStream.getAudioTracks().length === 0) ? (
            <div
              className={cn(
                'z-30 flex flex-col items-center gap-2 px-4',
                isVideoMode ? 'absolute inset-x-0 top-20' : 'relative pt-1',
              )}
            >
              {anyAudioBlocked ? (
                <button
                  type="button"
                  onClick={() => setAudioRetryNonce((n) => n + 1)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#25D366] px-4 py-1.5 text-xs font-semibold text-[#04241a] shadow-lg transition-colors hover:bg-[#20bd5a]"
                >
                  <Volume2 className="size-4" aria-hidden="true" />
                  Tap to enable call audio
                </button>
              ) : null}
              {mediaError || !localStream || localStream.getAudioTracks().length === 0 ? (
                <div className="flex flex-col items-center gap-1 text-center">
                  <button
                    type="button"
                    onClick={() => void callManager.requestMediaAccess(activeCall.kind)}
                    className="inline-flex items-center gap-2 rounded-full bg-amber-400 px-4 py-1.5 text-xs font-semibold text-[#111b21] shadow-lg transition-colors hover:bg-amber-300"
                  >
                    <Mic className="size-4" aria-hidden="true" />
                    {activeCall.kind === 'video' ? 'Enable Mic & Camera' : 'Enable Microphone'}
                  </button>
                  {mediaError === 'denied' ? (
                    <p className="max-w-xs rounded-lg bg-black/55 px-2.5 py-1 text-[11px] text-amber-200 backdrop-blur-sm">
                      Blocked in browser settings — tap the lock icon in the address bar → Permissions → Allow, then retry.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Call Content Stage */}
          {isVideoMode ? (
            <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[#0b1114]">
              {isRinging ? (
                <>
                  {hasLocalVideo ? (
                    <VideoSurface
                      name="You"
                      seed={me?.id ?? 'me'}
                      avatarUrl={me?.avatarUrl}
                      stream={localStream}
                      mirror={mirrorSelf}
                      videoEnabled={hasLocalVideo}
                      audioMuted={!mediaState.audioEnabled}
                      variant="stage"
                    />
                  ) : null}
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/50 px-6 text-center backdrop-blur-[2px]">
                    <div className="relative mb-5 flex items-center justify-center">
                      {anyTargetOnline ? (
                        <span
                          className="absolute size-32 animate-ping rounded-full bg-[#25D366]/25"
                          aria-hidden="true"
                        />
                      ) : null}
                      <div
                        className={cn(
                          'relative rounded-full p-1 ring-2',
                          anyTargetOnline ? 'ring-[#25D366]/80' : 'ring-white/25',
                        )}
                      >
                        <ChatAvatar
                          name={callTitle}
                          seed={
                            isGroup
                              ? activeCall.conversationId
                              : (primaryTarget?.userId ?? activeCall.callId)
                          }
                          avatarUrl={isGroup ? null : primaryTarget?.avatarUrl}
                          isGroup={isGroup}
                          size="xl"
                        />
                      </div>
                    </div>
                    <h2 className="text-2xl font-semibold tracking-tight text-white drop-shadow">
                      {callTitle}
                    </h2>
                    <p className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-white/85">
                      <Video className="size-4 text-[#25D366]" aria-hidden="true" />
                      {anyTargetOnline ? `Calling ${callTitle}…` : `${callTitle} appears offline`}
                    </p>
                    {!anyTargetOnline ? (
                      <p className="mt-2 max-w-xs text-xs text-white/65">
                        They&apos;ll see the incoming call alert once their device receives the notification.
                      </p>
                    ) : null}
                  </div>
                </>
              ) : !isGroup && peers.length === 1 ? (
                <>
                  <VideoSurface
                    name={peers[0].name}
                    seed={peers[0].userId}
                    avatarUrl={peers[0].avatarUrl}
                    stream={remoteStreams[peers[0].userId] ?? null}
                    isScreenShare={Boolean(peers[0].mediaState.screenSharing)}
                    videoEnabled={peers[0].mediaState.videoEnabled || peers[0].mediaState.screenSharing}
                    audioMuted={!peers[0].mediaState.audioEnabled}
                    speaking={activeSpeakerId === peers[0].userId}
                    variant="stage"
                  />
                  {/* Floating Portrait Self-PiP */}
                  <div className="absolute right-3.5 bottom-24 z-20 w-28 sm:right-5 sm:bottom-28 sm:w-36">
                    <VideoSurface
                      name="You"
                      seed={me?.id ?? 'me'}
                      avatarUrl={me?.avatarUrl}
                      stream={localStream}
                      mirror={mirrorSelf}
                      isScreenShare={Boolean(mediaState.screenSharing)}
                      videoEnabled={hasLocalVideo}
                      audioMuted={!mediaState.audioEnabled}
                      speaking={activeSpeakerId === 'me'}
                      variant="pip"
                      onFlipCamera={() => void callManager.flipCamera()}
                    />
                  </div>
                </>
              ) : (
                <div
                  className={cn(
                    'grid h-full w-full max-w-5xl content-center gap-2.5 px-3 pt-20 pb-28 sm:gap-3 sm:px-5',
                    peers.length === 0
                      ? 'max-w-xl grid-cols-1'
                      : peers.length === 1
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-2',
                  )}
                >
                  {peers.map((peer) => (
                    <VideoSurface
                      key={peer.userId}
                      name={peer.name}
                      seed={peer.userId}
                      avatarUrl={peer.avatarUrl}
                      stream={remoteStreams[peer.userId] ?? null}
                      videoEnabled={peer.mediaState.videoEnabled || peer.mediaState.screenSharing}
                      audioMuted={!peer.mediaState.audioEnabled}
                      speaking={activeSpeakerId === peer.userId}
                      variant="tile"
                    />
                  ))}
                  <VideoSurface
                    name="You"
                    seed={me?.id ?? 'me'}
                    avatarUrl={me?.avatarUrl}
                    stream={localStream}
                    mirror={mirrorSelf}
                    videoEnabled={hasLocalVideo}
                    audioMuted={!mediaState.audioEnabled}
                    speaking={activeSpeakerId === 'me'}
                    variant="tile"
                  />
                </div>
              )}
            </div>
          ) : (
            /* Audio Call Atmospheric Stage (WhatsApp Reference) */
            <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-28">
              {isGroup && peers.length >= 1 ? (
                <div className="grid w-full max-w-2xl grid-cols-2 gap-3 sm:gap-4">
                  {peers.map((peer) => {
                    const speaking = activeSpeakerId === peer.userId;
                    return (
                      <div
                        key={peer.userId}
                        className={cn(
                          'relative flex flex-col items-center justify-center gap-3 rounded-2xl border bg-[#182229]/90 px-4 py-7 transition-shadow',
                          speaking ? 'border-[#25D366] ring-2 ring-[#25D366]/60' : 'border-white/10',
                        )}
                      >
                        <ChatAvatar
                          name={peer.name}
                          seed={peer.userId}
                          avatarUrl={peer.avatarUrl}
                          size="lg"
                        />
                        <span className="max-w-full truncate text-sm font-medium text-white">
                          {peer.name}
                        </span>
                        {!peer.mediaState.audioEnabled ? (
                          <span className="absolute top-3 right-3 rounded-full bg-black/50 p-1 text-red-300">
                            <MicOff className="size-3.5" aria-label="Muted" />
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                  <div
                    className={cn(
                      'relative flex flex-col items-center justify-center gap-3 rounded-2xl border bg-[#182229]/90 px-4 py-7 transition-shadow',
                      activeSpeakerId === 'me'
                        ? 'border-[#25D366] ring-2 ring-[#25D366]/60'
                        : 'border-white/10',
                    )}
                  >
                    <ChatAvatar name="You" seed={me?.id ?? 'me'} avatarUrl={me?.avatarUrl} size="lg" />
                    <span className="text-sm font-medium text-white">You</span>
                    {!mediaState.audioEnabled ? (
                      <span className="absolute top-3 right-3 rounded-full bg-black/50 p-1 text-red-300">
                        <MicOff className="size-3.5" aria-label="Muted" />
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center text-center">
                  <div className="relative mb-7 flex items-center justify-center">
                    {isRinging && anyTargetOnline ? (
                      <>
                        <span
                          className="absolute size-36 animate-ping rounded-full bg-[#25D366]/15"
                          aria-hidden="true"
                        />
                        <span
                          className="absolute size-32 rounded-full border border-[#25D366]/35"
                          aria-hidden="true"
                        />
                      </>
                    ) : activeSpeakerId && activeSpeakerId !== 'me' ? (
                      <span
                        className="absolute size-32 animate-pulse rounded-full bg-[#25D366]/20 ring-2 ring-[#25D366]/60"
                        aria-hidden="true"
                      />
                    ) : null}
                    <div
                      className={cn(
                        'relative rounded-full p-1.5 ring-2 transition-colors',
                        anyTargetOnline ? 'ring-[#25D366]/60' : 'ring-white/20',
                      )}
                    >
                      <ChatAvatar
                        name={callTitle}
                        seed={
                          isGroup
                            ? activeCall.conversationId
                            : (primaryTarget?.userId ?? peers[0]?.userId ?? activeCall.callId)
                        }
                        avatarUrl={isGroup ? null : (peers[0]?.avatarUrl ?? primaryTarget?.avatarUrl)}
                        isGroup={isGroup}
                        size="xl"
                      />
                    </div>
                  </div>

                  <h2 className="text-2xl font-semibold tracking-tight text-white">{callTitle}</h2>
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-white/75 tabular-nums">
                    <Phone className="size-3.5 text-[#25D366]" aria-hidden="true" />
                    {activeCall.connectedAt
                      ? timerLabel
                      : anyTargetOnline
                        ? `Calling ${callTitle}…`
                        : `${callTitle} appears offline`}
                  </p>
                  {!anyTargetOnline && isRinging ? (
                    <p className="mt-2 max-w-xs text-xs text-white/55">
                      They&apos;ll see the incoming call alert once their device receives the notification.
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* Family Scam Shield Alert Banner */}
          {scamAlert ? (
            <div
              role="alert"
              className="pointer-events-auto absolute top-16 right-4 left-4 z-40 mx-auto max-w-lg rounded-2xl border border-rose-400 bg-rose-950/95 p-3 text-white shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 size-5 shrink-0 text-rose-300" aria-hidden="true" />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="font-bold text-rose-100">
                    {scamAlert.headline} ({scamAlert.score}/100)
                  </p>
                  <p className="mt-0.5 text-rose-100/90">{scamAlert.advice}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const suspectId = peerId1to1;
                        callManager.endCall();
                        if (suspectId) {
                          void apiFetch(`/api/users/me/blocks/${encodeURIComponent(suspectId)}`, {
                            method: 'POST',
                          })
                            .then(() => toast.success('Call ended and caller blocked'))
                            .catch(() => undefined);
                        }
                      }}
                      className="rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-400"
                    >
                      End Call &amp; Block
                    </button>
                    <button
                      type="button"
                      disabled={guardianSent}
                      onClick={() => {
                        if (!scamAlert.category) return;
                        setGuardianSent(true);
                        void apiFetch<{ guardianNotified: boolean; guardianName: string | null }>(
                          '/api/safety/scam-alert',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              source: 'call',
                              category: scamAlert.category,
                              score: scamAlert.score,
                              signals: scamAlert.signals,
                              excerpt: scamAlertExcerpt,
                              suspectUserId: peerId1to1 ?? undefined,
                              conversationId: activeCall.conversationId,
                              callId: activeCall.callId,
                            }),
                          },
                        )
                          .then((res) =>
                            toast.success(
                              res.guardianNotified
                                ? `Alerted Family Guardian (${res.guardianName ?? 'guardian'})`
                                : 'Logged scam alert',
                            ),
                          )
                          .catch(() => setGuardianSent(false));
                      }}
                      className="rounded-lg border border-rose-300/60 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/10 disabled:opacity-60"
                    >
                      {guardianSent ? 'Guardian Alerted' : 'Alert Family Guardian'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Floating Call Reactions */}
          {floatingReactions.length > 0 ? (
            <div
              aria-live="polite"
              className="pointer-events-none fixed bottom-28 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2"
            >
              {floatingReactions.slice(-5).map((r) => (
                <span
                  key={r.id}
                  className="animate-bounce rounded-full bg-black/55 px-2.5 py-1 text-2xl shadow-lg backdrop-blur-sm"
                >
                  {r.emoji}
                </span>
              ))}
            </div>
          ) : null}

          {/* Sleek Floating WhatsApp-Style Bottom Dock */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2.5 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {captions.length > 0 ? (
              <div
                aria-live="polite"
                className="pointer-events-none max-w-lg rounded-2xl border border-white/15 bg-black/75 px-3.5 py-2 text-center text-white shadow-xl backdrop-blur-md"
              >
                {captions.slice(-2).map((c) => {
                  const senderLabel =
                    c.fromUserId === me?.id
                      ? 'You'
                      : (peers.find((p) => p.userId === c.fromUserId)?.name ?? 'Caller');
                  return (
                    <div key={c.id} className="py-0.5">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-white/50">
                        {senderLabel}
                      </p>
                      {c.translatedText && c.translatedText !== c.text ? (
                        <>
                          <p className="text-sm font-semibold text-emerald-300">{c.translatedText}</p>
                          <p className="text-[11px] text-white/65">{c.text}</p>
                        </>
                      ) : (
                        <p className="text-xs text-white/90">{c.text}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {liveDubOpen ? (
              <div className="pointer-events-auto flex w-[min(92vw,460px)] flex-col gap-2 rounded-2xl border border-white/10 bg-[#182229]/95 px-3 py-2.5 text-xs text-white shadow-2xl backdrop-blur-md">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <label className="flex items-center gap-1">
                    <span className="text-white/65">Speak</span>
                    <select
                      value={speakLang}
                      onChange={(e) => setSpeakLang(e.target.value)}
                      className="rounded bg-black/40 px-1.5 py-1 text-xs text-white"
                    >
                      {LIVE_DUB_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1">
                    <span className="text-white/65">Hear</span>
                    <select
                      value={targetLang}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="rounded bg-black/40 px-1.5 py-1 text-xs text-white"
                    >
                      {LIVE_DUB_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setDubAudioEnabled((v) => !v)}
                    className={cn(
                      'rounded-lg px-2 py-1 text-[11px] font-medium',
                      dubAudioEnabled ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 text-white/75',
                    )}
                  >
                    {dubAudioEnabled ? 'Dub Audio ON' : 'Captions only'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!liveDubActive) primeSpeechSynthesis();
                      setLiveDubActive((v) => !v);
                    }}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-[11px] font-semibold',
                      liveDubActive ? 'bg-emerald-500 text-black' : 'bg-white/15 text-white hover:bg-white/25',
                    )}
                  >
                    {liveDubActive ? 'Stop Dub' : 'Start Live Dub'}
                  </button>
                </div>

                {liveDubActive || dubError ? (
                  <div className="flex items-center justify-center gap-2 text-[11px]">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                        dubStatus === 'listening' || dubStatus === 'native'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : dubStatus === 'manual'
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-white/10 text-white/70',
                      )}
                    >
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          dubStatus === 'listening' || dubStatus === 'native'
                            ? 'animate-pulse bg-emerald-400'
                            : dubStatus === 'manual'
                              ? 'bg-amber-400'
                              : 'bg-white/50',
                        )}
                        aria-hidden="true"
                      />
                      {dubStatus === 'listening'
                        ? 'Listening'
                        : dubStatus === 'native'
                          ? typeof navigator !== 'undefined' && navigator.userAgent.includes('AllGoodDesktop')
                            ? 'Desktop Mic'
                            : 'Android Mic'
                          : dubStatus === 'manual'
                            ? 'Type to Dub'
                            : 'Ready'}
                    </span>
                    {dubError ? <span className="text-white/70">{dubError}</span> : null}
                  </div>
                ) : null}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = dubDraft.trim();
                    if (!text) return;
                    primeSpeechSynthesis();
                    callManager.sendCollab('caption', {
                      id: `cap-m-${Date.now()}`,
                      text,
                      lang: speakLang,
                      isFinal: true,
                    });
                    setDubDraft('');
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={dubDraft}
                    onChange={(e) => setDubDraft(e.target.value)}
                    placeholder="Type to speak & translate live…"
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-white/45 focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Send live caption"
                    className="inline-flex shrink-0 items-center justify-center rounded-lg bg-emerald-500 px-2.5 py-1.5 text-black hover:bg-emerald-400 disabled:opacity-40"
                    disabled={!dubDraft.trim()}
                  >
                    <Send className="size-3.5" aria-hidden="true" />
                  </button>
                </form>
              </div>
            ) : null}

            {reactOpen ? (
              <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/10 bg-[#182229]/95 px-3 py-1.5 shadow-2xl backdrop-blur-md">
                {['👍', '❤️', '😂', '😮', '👏', '🎉'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`React ${emoji}`}
                    onClick={() => {
                      callManager.sendCollab('reaction', { emoji });
                      setReactOpen(false);
                    }}
                    className="rounded-full p-1.5 text-xl transition-transform hover:scale-125 hover:bg-white/10"
                  >
                    {emoji}
                  </button>
                ))}
                <span className="mx-0.5 h-5 w-px bg-white/15" aria-hidden="true" />
                <button
                  type="button"
                  aria-label={raisedHands[me?.id ?? ''] ? 'Lower hand' : 'Raise hand'}
                  aria-pressed={Boolean(raisedHands[me?.id ?? ''])}
                  onClick={() => {
                    const nextRaised = !raisedHands[me?.id ?? ''];
                    callManager.sendCollab('hand', { raised: nextRaised });
                    setReactOpen(false);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors',
                    raisedHands[me?.id ?? '']
                      ? 'bg-amber-400 text-[#111b21]'
                      : 'text-white hover:bg-white/10',
                  )}
                >
                  <Hand className="size-3.5" aria-hidden="true" />
                  {raisedHands[me?.id ?? ''] ? 'Lower' : 'Hand'}
                </button>
              </div>
            ) : null}

            {moreOpen ? (
              <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#182229]/95 px-3 py-2 shadow-2xl backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setLiveDubOpen((v) => !v);
                  }}
                  aria-label="allgood? Live Dub translation"
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-colors',
                    liveDubActive || liveDubOpen
                      ? 'bg-[#25D366]/20 text-[#25D366]'
                      : 'text-white/90 hover:bg-white/10',
                  )}
                >
                  <Languages className="size-4.5" aria-hidden="true" />
                  <span>Live Dub</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    if (blockUnknownScreenShare && isUnknownCaller && !mediaState.screenSharing) {
                      toast.warning(
                        'Scam Shield blocked screen sharing with an unknown caller. Save them as a contact first or turn off this protection in Settings > Security.',
                      );
                      return;
                    }
                    void callManager.toggleScreenShare();
                  }}
                  aria-label="Share screen"
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-colors',
                    mediaState.screenSharing
                      ? 'bg-[#25D366]/20 text-[#25D366]'
                      : 'text-white/90 hover:bg-white/10',
                  )}
                >
                  <MonitorUp className="size-4.5" aria-hidden="true" />
                  <span>Share</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    if (recording) stopCallRecording();
                    else setConsentOpen(true);
                  }}
                  aria-label={recording ? 'Stop recording' : 'Record call'}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-colors',
                    recording ? 'bg-[#ef233c]/25 text-red-300' : 'text-white/90 hover:bg-white/10',
                  )}
                >
                  <CircleDot className="size-4.5" aria-hidden="true" />
                  <span>{recording ? 'Stop' : 'Record'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setDevicesOpen(true);
                  }}
                  aria-label="Audio and video devices"
                  className="flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/10"
                >
                  <Settings2 className="size-4.5" aria-hidden="true" />
                  <span>Devices</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void callManager.toggleNoiseSuppression().then((enabled) => {
                      setNoiseSuppressed(enabled);
                      toast.success(enabled ? 'Noise suppression ON' : 'Noise suppression OFF');
                    });
                  }}
                  aria-label="Toggle noise suppression"
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-colors',
                    noiseSuppressed ? 'bg-[#25D366]/20 text-[#25D366]' : 'text-white/75 hover:bg-white/10',
                  )}
                >
                  <Mic className="size-4.5" aria-hidden="true" />
                  <span>{noiseSuppressed ? 'NR On' : 'NR Off'}</span>
                </button>
                {isVideoMode ? (
                  <button
                    type="button"
                    onClick={() => {
                      const order: Array<'none' | 'low-light' | 'warm' | 'bw' | 'soft-blur'> = [
                        'none',
                        'low-light',
                        'warm',
                        'bw',
                        'soft-blur',
                      ];
                      const next = order[(order.indexOf(videoFilter) + 1) % order.length]!;
                      setVideoFilter(next);
                      void callManager.setVideoFilter(next);
                      toast.info(`Filter: ${next}`);
                    }}
                    aria-label="Cycle video filter"
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-colors',
                      videoFilter !== 'none' ? 'bg-amber-400/25 text-amber-200' : 'text-white/90 hover:bg-white/10',
                    )}
                  >
                    <Video className="size-4.5" aria-hidden="true" />
                    <span className="capitalize">{videoFilter === 'none' ? 'Filter' : videoFilter}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-white/10 bg-[#182229]/95 px-3 py-2.5 shadow-2xl backdrop-blur-md sm:gap-3.5 sm:px-4">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setReactOpen((v) => !v);
                }}
                aria-label="Reactions and raise hand"
                aria-expanded={reactOpen}
                className={cn(
                  'inline-flex size-11 items-center justify-center rounded-full transition-colors sm:size-12',
                  reactOpen || raisedHands[me?.id ?? '']
                    ? 'bg-amber-400 text-[#111b21]'
                    : 'bg-white/12 text-white hover:bg-white/20',
                )}
              >
                <Smile className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setReactOpen(false);
                  setMoreOpen((v) => !v);
                }}
                aria-label="More call options"
                aria-expanded={moreOpen}
                className={cn(
                  'inline-flex size-11 items-center justify-center rounded-full transition-colors sm:size-12',
                  moreOpen ? 'bg-white text-[#111b21]' : 'bg-white/12 text-white hover:bg-white/20',
                )}
              >
                <MoreHorizontal className="size-5" aria-hidden="true" />
              </button>

              {isVideoMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => callManager.toggleVideo()}
                    aria-label={mediaState.videoEnabled ? 'Turn off camera' : 'Turn on camera'}
                    className={cn(
                      'inline-flex size-12 items-center justify-center rounded-full transition-colors',
                      mediaState.videoEnabled
                        ? 'bg-white/12 text-white hover:bg-white/20'
                        : 'bg-white text-[#111b21] hover:bg-white/90',
                    )}
                  >
                    {mediaState.videoEnabled ? (
                      <Video className="size-5" aria-hidden="true" />
                    ) : (
                      <VideoOff className="size-5" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void callManager.flipCamera()}
                    aria-label="Switch camera"
                    title="Flip camera"
                    className="inline-flex size-12 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/20"
                  >
                    <SwitchCamera className="size-5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleToggleSpeaker}
                    aria-label={speakerOn ? 'Turn off speaker' : 'Turn on speaker'}
                    className={cn(
                      'inline-flex size-12 items-center justify-center rounded-full transition-colors',
                      speakerOn
                        ? 'bg-white text-[#111b21] hover:bg-white/90'
                        : 'bg-white/12 text-white hover:bg-white/20',
                    )}
                  >
                    {speakerOn ? (
                      <Volume2 className="size-5" aria-hidden="true" />
                    ) : (
                      <Volume1 className="size-5" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => callManager.toggleVideo()}
                    aria-label="Turn on camera"
                    title="Switch to video call"
                    className="inline-flex size-12 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/20"
                  >
                    <Video className="size-5" aria-hidden="true" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => callManager.toggleAudio()}
                aria-label={mediaState.audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
                className={cn(
                  'inline-flex size-12 items-center justify-center rounded-full transition-colors',
                  mediaState.audioEnabled
                    ? 'bg-white/12 text-white hover:bg-white/20'
                    : 'bg-white text-[#111b21] hover:bg-white/90',
                )}
              >
                {mediaState.audioEnabled ? (
                  <Mic className="size-5" aria-hidden="true" />
                ) : (
                  <MicOff className="size-5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (recording) stopCallRecording();
                  callManager.endCall();
                }}
                aria-label="End call"
                className="inline-flex size-12 items-center justify-center rounded-full bg-[#ef233c] text-white shadow-lg transition-colors hover:bg-[#dc1d34]"
              >
                <PhoneOff className="size-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Whiteboard / Code Pad Drawer */}
        {collabOpen ? (
          <div className="h-[46%] w-full shrink-0 border-t border-white/10 md:h-full md:max-w-md md:border-t-0 md:border-l">
            <CallCollabPanel conversationId={activeCall.conversationId} />
          </div>
        ) : null}
      </div>

      <Dialog open={devicesOpen} onOpenChange={setDevicesOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Call devices</DialogTitle>
            <DialogDescription>Switch microphone, camera, or speaker.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label htmlFor="call-mic-select" className="font-medium text-muted-foreground">
                Microphone
              </label>
              <select
                id="call-mic-select"
                value={selectedAudioDeviceId}
                onChange={(e) => {
                  setSelectedAudioDeviceId(e.target.value);
                  void callManager.switchAudioInput(e.target.value);
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                {devices
                  .filter((d) => d.kind === 'audioinput')
                  .map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="call-cam-select" className="font-medium text-muted-foreground">
                Camera
              </label>
              <select
                id="call-cam-select"
                value={selectedVideoDeviceId}
                onChange={(e) => {
                  setSelectedVideoDeviceId(e.target.value);
                  void callManager.switchVideoInput(e.target.value);
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                {devices
                  .filter((d) => d.kind === 'videoinput')
                  .map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="call-speaker-select" className="font-medium text-muted-foreground">
                Speaker
              </label>
              <select
                id="call-speaker-select"
                value={outputDeviceId}
                onChange={(e) => setOutputDeviceId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                <option value="">System default</option>
                {devices
                  .filter((d) => d.kind === 'audiooutput')
                  .map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Speaker ${i + 1}`}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={consentOpen} onOpenChange={setConsentOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Record call?</DialogTitle>
            <DialogDescription>
              Make sure everyone on this call has agreed before recording. The recording saves locally as a .webm file.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setConsentOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={startCallRecording}>
              Confirm & Record
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
