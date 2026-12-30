'use client';

import type { ActiveCallDTO, CallCollabInput, CallKind, IceServerDTO } from '@chat/shared';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import { primeCallAudio, stopAllRingtones } from './ringtone';
import { getInitialMediaState, useCallStore, type NotePayload, type StrokePayload } from './useCallStore';

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: { ideal: true },
  noiseSuppression: { ideal: true },
  autoGainControl: { ideal: true },
  channelCount: { ideal: 1 },
};

export function canScreenShare(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  );
}

class RelayCallManager {
  private pcs = new Map<string, RTCPeerConnection>();
  private dataChannels = new Map<string, RTCDataChannel>();
  private iceQueue = new Map<string, RTCIceCandidateInit[]>();
  private remoteTrackStreams = new Map<string, MediaStream>();
  private pendingRenegotiations = new Set<string>();
  private iceRestartAttempts = new Map<string, number>();
  private iceDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private iceServers: IceServerDTO[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  private cameraTrack: MediaStreamTrack | null = null;
  private screenStream: MediaStream | null = null;
  private attemptId = 0;
  private joiningCallId: string | null = null;
  private switchingCamera = false;

  isForCurrentCall(callId: string): boolean {
    return useCallStore.getState().activeCall?.callId === callId || this.joiningCallId === callId;
  }

  private async fetchIceServers(): Promise<void> {
    try {
      const res = await apiFetch<{ iceServers: IceServerDTO[] }>('/api/calls/ice-servers');
      if (Array.isArray(res.iceServers) && res.iceServers.length > 0) {
        this.iceServers = res.iceServers;
      }
    } catch {
      // Keep public STUN fallback.
    }
  }

  private async classifyMediaError(
    lastErr: unknown,
    kind: CallKind,
  ): Promise<'denied' | 'gesture_required' | 'unavailable'> {
    const errName =
      typeof lastErr === 'object' && lastErr !== null && 'name' in lastErr
        ? String((lastErr as { name?: unknown }).name ?? '')
        : '';
    const isPermErr =
      errName === 'NotAllowedError' ||
      errName === 'PermissionDeniedError' ||
      errName === 'SecurityError';
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const permName = (kind === 'video' ? 'camera' : 'microphone') as PermissionName;
        const micPerm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (micPerm.state === 'denied') return 'denied';
        if (permName === 'camera') {
          const camPerm = await navigator.permissions.query({ name: permName });
          if (camPerm.state === 'denied' && micPerm.state !== 'granted') return 'denied';
        }
      } catch {
        // Ignore unsupported Permissions API query (e.g. Safari/Firefox).
      }
    }
    return isPermErr ? 'gesture_required' : 'unavailable';
  }

  private async acquireLocalMedia(kind: CallKind): Promise<{
    stream: MediaStream | null;
    error: 'denied' | 'gesture_required' | 'unavailable' | null;
    hadVideoFallback?: boolean;
  }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return { stream: null, error: 'unavailable' };
    }
    const isPermErr = (err: unknown) => {
      const name =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name ?? '')
          : '';
      return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
    };

    let lastErr: unknown = null;
    if (kind === 'video') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        });
        return { stream, error: null };
      } catch (err) {
        lastErr = err;
        if (!isPermErr(err)) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
            return { stream, error: null };
          } catch (err2) {
            lastErr = err2;
          }
        }
      }
      // Fallback to audio-only when camera is unavailable or blocked.
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: false,
        });
        return { stream, error: null, hadVideoFallback: true };
      } catch (err3) {
        lastErr = err3;
        if (!isPermErr(err3)) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            return { stream, error: null, hadVideoFallback: true };
          } catch (err4) {
            lastErr = err4;
          }
        }
      }
      return { stream: null, error: await this.classifyMediaError(lastErr, 'video') };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: false,
      });
      return { stream, error: null };
    } catch (err) {
      lastErr = err;
      if (!isPermErr(err)) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          return { stream, error: null };
        } catch (err2) {
          lastErr = err2;
        }
      }
    }
    return { stream: null, error: await this.classifyMediaError(lastErr, 'audio') };
  }

  private notifyMediaError(error: 'denied' | 'gesture_required' | 'unavailable'): void {
    if (error === 'denied') {
      toast.warning(
        'Mic/camera is blocked in browser site settings — tap the lock icon in your address bar → Permissions → Allow, then tap Enable Mic & Camera.',
      );
    } else if (error === 'gesture_required') {
      toast.warning('Tap "Enable Mic & Camera" to allow browser access for this call.');
    } else {
      toast.warning('No working microphone found — check if another app is using it.');
    }
  }

  private async renegotiateAllPeers(callId: string): Promise<void> {
    for (const [peerId, pc] of this.pcs.entries()) {
      if (pc.signalingState !== 'stable') {
        this.pendingRenegotiations.add(peerId);
        continue;
      }
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        getSocket().emit('call:offer', {
          callId,
          toUserId: peerId,
          sdp: { type: offer.type, sdp: offer.sdp },
        });
      } catch {
        // Ignore transient renegotiation errors if call ends.
      }
    }
  }

  private async tryIceRestart(callId: string, peerId: string, pc: RTCPeerConnection): Promise<void> {
    const myId = useAuth.getState().user?.id ?? '';
    if (!myId || myId >= peerId) return; // Let lexicographically smaller peer drive restarts to avoid glare.
    const tries = this.iceRestartAttempts.get(peerId) ?? 0;
    if (tries >= 3 || pc.signalingState !== 'stable' || this.pcs.get(peerId) !== pc) return;
    this.iceRestartAttempts.set(peerId, tries + 1);
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      getSocket().emit('call:offer', {
        callId,
        toUserId: peerId,
        sdp: { type: offer.type, sdp: offer.sdp },
      });
    } catch {
      // Ignore if peer closed mid-restart.
    }
  }

  async requestMediaAccess(kind?: CallKind): Promise<boolean> {
    const store = useCallStore.getState();
    const call = store.activeCall;
    const targetKind: CallKind = kind ?? call?.kind ?? 'audio';
    const existingAudio = store.localStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

    // Upgrading an active audio call to video must NOT stop/unmute the existing mic track.
    if (targetKind === 'video' && existingAudio) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        toast.warning('Camera not available in this browser');
        return false;
      }
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: store.facingMode },
        });
        const camTrack = camStream.getVideoTracks()[0];
        if (!camTrack) return false;
        await this.replaceLocalVideoTrack(camTrack, this.resolveTrackFacing(camTrack, store.facingMode));
        toast.success('Camera enabled');
        return true;
      } catch (err) {
        const classified = await this.classifyMediaError(err, 'video');
        if (classified === 'denied') {
          toast.warning('Camera is blocked in browser settings — allow Camera permission to turn on video.');
        } else {
          toast.warning('Could not access camera');
        }
        return false;
      }
    }

    const mediaResult = await this.acquireLocalMedia(targetKind);
    if (!mediaResult.stream) {
      store.setMediaError(mediaResult.error);
      if (mediaResult.error) this.notifyMediaError(mediaResult.error);
      return false;
    }

    const acquired = mediaResult.stream;
    const prevStream = store.localStream;
    const nextTracks: MediaStreamTrack[] = [];
    const newAudio = acquired.getAudioTracks()[0] ?? null;
    const newVideo = acquired.getVideoTracks()[0] ?? null;

    if (prevStream) {
      for (const t of prevStream.getTracks()) {
        if ((t.kind === 'audio' && newAudio) || (t.kind === 'video' && newVideo)) {
          t.stop();
        } else {
          nextTracks.push(t);
        }
      }
    }
    if (newAudio) {
      newAudio.enabled = true;
      nextTracks.push(newAudio);
    }
    if (newVideo) {
      newVideo.enabled = true;
      this.cameraTrack = newVideo;
      nextTracks.push(newVideo);
    }

    const combined = new MediaStream(nextTracks);
    store.setLocalStream(combined);
    store.setMediaError(null);
    const nextMedia = {
      ...store.mediaState,
      audioEnabled: combined.getAudioTracks().length > 0 ? (newAudio ? true : store.mediaState.audioEnabled) : false,
      videoEnabled: combined.getVideoTracks().length > 0 ? (newVideo ? true : store.mediaState.videoEnabled) : false,
    };
    store.setMediaState(nextMedia);

    let needsRenegotiation = false;
    for (const pc of this.pcs.values()) {
      for (const track of [newAudio, newVideo]) {
        if (!track) continue;
        const sender =
          pc.getSenders().find((s) => s.track?.kind === track.kind) ??
          pc.getTransceivers().find((t) => t.receiver.track?.kind === track.kind)?.sender;
        if (sender) {
          await sender.replaceTrack(track).catch(() => undefined);
        } else {
          pc.addTrack(track, combined);
          needsRenegotiation = true;
        }
      }
    }
    if (call) {
      getSocket().emit('call:media-state', {
        callId: call.callId,
        ...nextMedia,
      });
      if (needsRenegotiation) {
        await this.renegotiateAllPeers(call.callId);
      }
    }
    toast.success(
      newVideo ? 'Microphone & camera enabled' : 'Microphone enabled',
    );
    return true;
  }

  private handleCollabPayload(
    kind: CallCollabInput['kind'],
    payload: unknown,
    fromUserId?: string,
  ): void {
    const store = useCallStore.getState();
    const sender = fromUserId ?? useAuth.getState().user?.id ?? 'peer';
    if (kind === 'stroke' && payload && typeof payload === 'object') {
      const candidate = payload as Partial<StrokePayload>;
      if (
        Array.isArray(candidate.points) &&
        candidate.points.length >= 2 &&
        candidate.points.length <= 250 &&
        candidate.points.every(
          (p) =>
            p &&
            typeof p.x === 'number' &&
            Number.isFinite(p.x) &&
            typeof p.y === 'number' &&
            Number.isFinite(p.y),
        ) &&
        typeof candidate.color === 'string' &&
        /^#[0-9a-fA-F]{6}$/.test(candidate.color) &&
        typeof candidate.width === 'number' &&
        Number.isFinite(candidate.width) &&
        candidate.width >= 1 &&
        candidate.width <= 40
      ) {
        store.addStroke(candidate as StrokePayload);
      }
    } else if (kind === 'clear') {
      store.clearStrokes();
    } else if (kind === 'note' && payload && typeof payload === 'object') {
      const p = payload as Partial<NotePayload>;
      if (typeof p.text === 'string' && p.text.length <= 20_000) {
        store.setNote({ text: p.text, language: typeof p.language === 'string' ? p.language : 'ts' });
      }
    } else if (kind === 'reaction' && payload && typeof payload === 'object') {
      const r = payload as { emoji?: unknown };
      if (typeof r.emoji === 'string' && r.emoji.length > 0 && r.emoji.length <= 16) {
        store.addFloatingReaction(r.emoji, sender);
      }
    } else if (kind === 'hand' && payload && typeof payload === 'object') {
      const h = payload as { raised?: unknown };
      if (typeof h.raised === 'boolean') {
        store.setHandRaised(sender, h.raised);
      }
    } else if (kind === 'caption' && payload && typeof payload === 'object') {
      const c = payload as { id?: unknown; text?: unknown; lang?: unknown; isFinal?: unknown };
      if (typeof c.id === 'string' && typeof c.text === 'string' && c.text.trim()) {
        store.addCaption({
          id: c.id.slice(0, 64),
          fromUserId: sender,
          text: c.text.trim().slice(0, 600),
          lang: typeof c.lang === 'string' ? c.lang.slice(0, 16) : 'en',
          isFinal: c.isFinal !== false,
          at: Date.now(),
        });
      }
    }
  }

  private wireDataChannel(peerId: string, dc: RTCDataChannel): void {
    this.dataChannels.set(peerId, dc);
    dc.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          kind: CallCollabInput['kind'];
          payload: unknown;
        };
        this.handleCollabPayload(msg.kind, msg.payload, peerId);
      } catch {
        // Ignore malformed collab frame.
      }
    };
    dc.onclose = () => {
      if (this.dataChannels.get(peerId) === dc) {
        this.dataChannels.delete(peerId);
      }
    };
  }

  private createPeerConnection(callId: string, peerId: string): RTCPeerConnection {
    const existing = this.pcs.get(peerId);
    if (existing) return existing;

    const hasTurn = this.iceServers.some((s) =>
      (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(u)),
    );
    const relayOnly = Boolean(useAuth.getState().user?.privacy?.relayCallsOnly) && hasTurn;
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      ...(relayOnly ? { iceTransportPolicy: 'relay' as const } : {}),
    });
    this.pcs.set(peerId, pc);

    const localStream = useCallStore.getState().localStream;
    if (localStream) {
      for (const track of localStream.getTracks()) {
        pc.addTrack(track, localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      const json = ev.candidate.toJSON();
      getSocket().emit('call:ice', {
        callId,
        toUserId: peerId,
        candidate: {
          candidate: json.candidate ?? '',
          sdpMid: json.sdpMid ?? null,
          sdpMLineIndex: json.sdpMLineIndex ?? null,
          usernameFragment: json.usernameFragment ?? null,
        },
      });
    };

    pc.ontrack = (ev) => {
      const accumulated = this.remoteTrackStreams.get(peerId) ?? new MediaStream();
      const sourceStream = ev.streams[0];
      const incomingTracks = sourceStream ? [...sourceStream.getTracks(), ev.track] : [ev.track];
      for (const track of incomingTracks) {
        if (track.readyState === 'ended') continue;
        // Evict stale tracks of the same kind so mid-call upgrades/screen shares render cleanly.
        for (const old of accumulated.getTracks()) {
          if (old.kind === track.kind && old.id !== track.id) {
            accumulated.removeTrack(old);
          }
        }
        if (!accumulated.getTracks().some((t) => t.id === track.id)) {
          accumulated.addTrack(track);
        }
      }
      this.remoteTrackStreams.set(peerId, accumulated);
      const emitSnapshot = () => {
        if (this.pcs.get(peerId) !== pc) return;
        const latest = this.remoteTrackStreams.get(peerId);
        if (!latest) return;
        const live = latest.getTracks().filter((t) => t.readyState !== 'ended');
        useCallStore.getState().setRemoteStream(peerId, new MediaStream(live));
      };
      emitSnapshot();
      ev.track.onunmute = emitSnapshot;
      ev.track.onended = () => {
        accumulated.removeTrack(ev.track);
        emitSnapshot();
      };
    };

    const syncConnectionStatus = () => {
      const state = pc.connectionState;
      const iceState = pc.iceConnectionState;
      const clearTimer = () => {
        const t = this.iceDisconnectTimers.get(peerId);
        if (t) {
          clearTimeout(t);
          this.iceDisconnectTimers.delete(peerId);
        }
      };
      if (state === 'connected' || iceState === 'connected' || iceState === 'completed') {
        clearTimer();
        this.iceRestartAttempts.delete(peerId);
        useCallStore.getState().setStatusText('Connected');
      } else if (state === 'connecting' || iceState === 'checking') {
        useCallStore.getState().setStatusText('Connecting…');
      } else if (state === 'failed' || iceState === 'failed') {
        clearTimer();
        useCallStore.getState().setStatusText('Reconnecting…');
        void this.tryIceRestart(callId, peerId, pc);
      } else if (iceState === 'disconnected') {
        useCallStore.getState().setStatusText('Reconnecting…');
        if (!this.iceDisconnectTimers.has(peerId)) {
          const timer = setTimeout(() => {
            this.iceDisconnectTimers.delete(peerId);
            if (pc.iceConnectionState === 'disconnected') {
              void this.tryIceRestart(callId, peerId, pc);
            }
          }, 5_000);
          this.iceDisconnectTimers.set(peerId, timer);
        }
      }
    };
    pc.onconnectionstatechange = syncConnectionStatus;
    pc.oniceconnectionstatechange = syncConnectionStatus;
    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable' && this.pendingRenegotiations.delete(peerId)) {
        const activeCall = useCallStore.getState().activeCall;
        if (activeCall) void this.renegotiateAllPeers(activeCall.callId);
      }
    };

    pc.ondatachannel = (ev) => {
      this.wireDataChannel(peerId, ev.channel);
    };

    return pc;
  }

  private async flushIceQueue(peerId: string, pc: RTCPeerConnection): Promise<void> {
    const queued = this.iceQueue.get(peerId);
    if (!queued || queued.length === 0) return;
    this.iceQueue.delete(peerId);
    for (const candidate of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
    }
  }

  private async initiateOffer(callId: string, peerId: string): Promise<void> {
    const pc = this.createPeerConnection(callId, peerId);
    if (pc.localDescription || pc.signalingState !== 'stable') {
      return;
    }
    if (!this.dataChannels.has(peerId)) {
      const dc = pc.createDataChannel('relay-collab');
      this.wireDataChannel(peerId, dc);
    }
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    getSocket().emit('call:offer', {
      callId,
      toUserId: peerId,
      sdp: { type: offer.type, sdp: offer.sdp },
    });
  }

  async startCall(conversationId: string, kind: CallKind, opts?: { lounge?: boolean }): Promise<void> {
    const store = useCallStore.getState();
    if (store.activeCall) {
      toast.info('You are already in a call');
      return;
    }
    const socket = getSocket();
    if (!socket.connected) {
      toast.error('Reconnecting to server — please try again in a moment');
      return;
    }

    stopAllRingtones();
    primeCallAudio();
    const myAttempt = ++this.attemptId;
    // Call getUserMedia synchronously inside the user tap gesture (parallel with ICE fetch).
    const mediaPromise = this.acquireLocalMedia(kind);
    const icePromise = this.fetchIceServers();
    const [mediaResult] = await Promise.all([mediaPromise, icePromise]);
    const localStream = mediaResult.stream;
    if (this.attemptId !== myAttempt) {
      localStream?.getTracks().forEach((t) => t.stop());
      return;
    }
    this.cameraTrack = localStream?.getVideoTracks()[0] ?? null;

    const initialMedia = getInitialMediaState(kind);
    if (!this.cameraTrack) initialMedia.videoEnabled = false;
    if (!localStream || localStream.getAudioTracks().length === 0) {
      initialMedia.audioEnabled = false;
      store.setMediaError(mediaResult.error ?? 'unavailable');
      this.notifyMediaError(mediaResult.error ?? 'unavailable');
    } else {
      store.setMediaError(null);
      if (mediaResult.hadVideoFallback) {
        toast.info('Camera unavailable — continuing with voice only');
      }
    }
    store.setLocalStream(localStream);
    store.setMediaState(initialMedia);
    store.setStatusText('Calling…');

    socket.timeout(10_000).emit(
      'call:invite',
      { conversationId, kind, ...(opts?.lounge ? { lounge: true } : {}) },
      (err, res) => {
      if (this.attemptId !== myAttempt) return;
      if (err || !res || !res.ok) {
        this.cleanup();
        const code = res && !res.ok ? res.error : '';
        const msg =
          code === 'CANNOT_CALL_BOT'
            ? "You can't call a bot"
            : code === 'BLOCKED'
              ? 'Cannot call this user while blocked'
              : code === 'CALL_FULL'
                ? 'Call is full (max 4)'
                : code === 'ROOM_EXPIRED'
                  ? 'This room has expired'
                  : 'Could not start call';
        toast.error(msg);
        return;
      }
      store.setActiveCall(res.call);
      store.setConversationActiveCall(res.call.conversationId, res.call);
      const myId = useAuth.getState().user?.id ?? '';
      const otherParticipants = res.call.participants.filter((p) => p.userId !== myId);
      if (otherParticipants.length > 0) {
        store.setStatusText('Connecting…');
        for (const p of otherParticipants) {
          if (myId < p.userId) {
            void this.initiateOffer(res.call.callId, p.userId);
          } else {
            this.createPeerConnection(res.call.callId, p.userId);
          }
        }
      } else if (res.call.ringingTargets?.some((t) => t.online)) {
        store.setStatusText('Ringing…');
      } else if ((res.call.ringingTargets?.length ?? 0) > 0) {
        store.setStatusText('Offline — waiting for answer…');
      } else {
        store.setStatusText('Calling…');
      }
    });
  }

  async acceptCall(call: ActiveCallDTO): Promise<void> {
    stopAllRingtones();
    if (typeof window !== 'undefined') {
      window.RelayNative?.dismissIncomingCall?.(call.callId);
    }
    primeCallAudio();
    const store = useCallStore.getState();
    store.setIncomingCall(null);
    this.joiningCallId = call.callId;

    const myAttempt = ++this.attemptId;
    // Call getUserMedia synchronously inside the user tap gesture (parallel with ICE fetch).
    const mediaPromise = this.acquireLocalMedia(call.kind);
    const icePromise = this.fetchIceServers();
    const [mediaResult] = await Promise.all([mediaPromise, icePromise]);
    const localStream = mediaResult.stream;
    if (this.attemptId !== myAttempt) {
      localStream?.getTracks().forEach((t) => t.stop());
      return;
    }
    this.cameraTrack = localStream?.getVideoTracks()[0] ?? null;

    const initialMedia = getInitialMediaState(call.kind);
    if (!this.cameraTrack) initialMedia.videoEnabled = false;
    if (!localStream || localStream.getAudioTracks().length === 0) {
      initialMedia.audioEnabled = false;
      store.setMediaError(mediaResult.error ?? 'unavailable');
      this.notifyMediaError(mediaResult.error ?? 'unavailable');
    } else {
      store.setMediaError(null);
      if (mediaResult.hadVideoFallback) {
        toast.info('Camera unavailable — continuing with voice only');
      }
    }
    store.setLocalStream(localStream);
    store.setMediaState(initialMedia);
    // Set activeCall before emitting call:accept so early SDP offers/ICE arriving before ack are never dropped.
    store.setActiveCall(call);
    store.setStatusText('Connecting…');

    const socket = getSocket();
    if (!socket.connected) {
      socket.connect();
    }
    socket.timeout(10_000).emit('call:accept', { callId: call.callId }, (err, res) => {
      if (this.attemptId !== myAttempt) return;
      this.joiningCallId = null;
      if (err || !res || !res.ok) {
        this.cleanup();
        const code = res && !res.ok ? res.error : '';
        toast.error(
          code === 'CALL_FULL'
            ? 'Call is full (max 4)'
            : code === 'CALL_ENDED'
              ? 'Call has already ended'
              : 'Could not join call',
        );
        return;
      }
      store.setActiveCall(res.call);
      store.setConversationActiveCall(res.call.conversationId, res.call);
      store.setStatusText('Connecting…');
      // Deterministic offer rule avoids SDP glare across 2-4 mesh peers.
      const myId = useAuth.getState().user?.id ?? '';
      for (const peer of res.call.participants) {
        if (peer.userId === myId) continue;
        if (myId < peer.userId && !this.pcs.get(peer.userId)?.localDescription) {
          void this.initiateOffer(res.call.callId, peer.userId);
        } else {
          this.createPeerConnection(res.call.callId, peer.userId);
        }
      }
    });
  }

  rejectCall(callId: string): void {
    stopAllRingtones();
    if (typeof window !== 'undefined') {
      window.RelayNative?.dismissIncomingCall?.(callId);
    }
    getSocket().emit('call:reject', { callId, reason: 'declined' });
    useCallStore.getState().setIncomingCall(null);
  }

  endCall(): void {
    stopAllRingtones();
    const active = useCallStore.getState().activeCall;
    if (active) {
      getSocket().emit('call:end', { callId: active.callId });
    }
    this.cleanup();
  }

  async onParticipantJoined(callId: string, userId: string): Promise<void> {
    const myId = useAuth.getState().user?.id ?? '';
    if (!myId || userId === myId) return;
    if (myId < userId) {
      await this.initiateOffer(callId, userId);
    } else {
      this.createPeerConnection(callId, userId);
    }
  }

  onParticipantLeft(userId: string): void {
    this.pcs.get(userId)?.close();
    this.pcs.delete(userId);
    this.dataChannels.get(userId)?.close();
    this.dataChannels.delete(userId);
    this.iceQueue.delete(userId);
    this.remoteTrackStreams.delete(userId);
    useCallStore.getState().updateParticipantLeft(userId);
  }

  async onOffer(callId: string, fromUserId: string, sdp: RTCSessionDescriptionInit): Promise<void> {
    try {
      const pc = this.createPeerConnection(callId, fromUserId);
      const myId = useAuth.getState().user?.id ?? '';
      const polite = myId > fromUserId;
      if (pc.signalingState !== 'stable') {
        if (!polite) return;
        await pc.setLocalDescription({ type: 'rollback' }).catch(() => undefined);
      }
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushIceQueue(fromUserId, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      getSocket().emit('call:answer', {
        callId,
        toUserId: fromUserId,
        sdp: { type: answer.type, sdp: answer.sdp },
      });
    } catch {
      // Ignore signaling errors if the call closed mid-negotiation.
    }
  }

  async onAnswer(fromUserId: string, sdp: RTCSessionDescriptionInit): Promise<void> {
    try {
      const pc = this.pcs.get(fromUserId);
      if (!pc) return;
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushIceQueue(fromUserId, pc);
    } catch {
      // Ignore signaling errors if the call closed mid-negotiation.
    }
  }

  async onIce(fromUserId: string, candidate: RTCIceCandidateInit): Promise<void> {
    const pc = this.pcs.get(fromUserId);
    if (!pc || !pc.remoteDescription) {
      const q = this.iceQueue.get(fromUserId) ?? [];
      if (q.length < 100) q.push(candidate);
      this.iceQueue.set(fromUserId, q);
      return;
    }
    await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
  }

  onRemoteCollab(kind: CallCollabInput['kind'], payload: unknown, fromUserId?: string): void {
    this.handleCollabPayload(kind, payload, fromUserId);
  }

  private filterRafId: number | null = null;
  private noiseSuppressed = true;
  private activeVideoFilter: 'none' | 'low-light' | 'warm' | 'bw' | 'soft-blur' = 'none';

  async setVideoFilter(filter: 'none' | 'low-light' | 'warm' | 'bw' | 'soft-blur'): Promise<void> {
    this.activeVideoFilter = filter;
    if (this.filterRafId !== null) {
      cancelAnimationFrame(this.filterRafId);
      this.filterRafId = null;
    }
    const store = useCallStore.getState();
    const rawTrack = this.cameraTrack;
    if (!rawTrack || rawTrack.readyState !== 'live') {
      toast.info('Turn on your camera first to use video filters');
      return;
    }
    const audioTracks = store.localStream?.getAudioTracks() ?? [];
    if (filter === 'none') {
      store.setLocalStream(new MediaStream([...audioTracks, rawTrack]));
      for (const pc of this.pcs.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(rawTrack).catch(() => undefined);
      }
      return;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([rawTrack]);
    await video.play().catch(() => undefined);
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    const cssFilter =
      filter === 'low-light'
        ? 'brightness(1.38) contrast(1.1)'
        : filter === 'warm'
          ? 'sepia(0.28) saturate(1.25) brightness(1.05)'
          : filter === 'bw'
            ? 'grayscale(1) contrast(1.15)'
            : 'blur(1.5px) brightness(1.06)';
    const draw = () => {
      if (this.activeVideoFilter !== filter || !ctx) return;
      ctx.filter = cssFilter;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      this.filterRafId = requestAnimationFrame(draw);
    };
    draw();
    const filteredStream = canvas.captureStream(24);
    const filteredTrack = filteredStream.getVideoTracks()[0];
    if (!filteredTrack) return;
    store.setLocalStream(new MediaStream([...audioTracks, filteredTrack]));
    for (const pc of this.pcs.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(filteredTrack).catch(() => undefined);
    }
  }

  async toggleNoiseSuppression(): Promise<boolean> {
    this.noiseSuppressed = !this.noiseSuppressed;
    const track = useCallStore.getState().localStream?.getAudioTracks()[0];
    if (track && typeof track.applyConstraints === 'function') {
      await track
        .applyConstraints({
          noiseSuppression: this.noiseSuppressed,
          echoCancellation: true,
        })
        .catch(() => undefined);
    }
    return this.noiseSuppressed;
  }

  toggleAudio(): void {
    const store = useCallStore.getState();
    const next = !store.mediaState.audioEnabled;
    if (next && (!store.localStream || store.localStream.getAudioTracks().length === 0)) {
      void this.requestMediaAccess('audio');
      return;
    }
    store.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    store.setMediaState({ audioEnabled: next });
    if (store.activeCall) {
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...store.mediaState,
        audioEnabled: next,
      });
    }
  }

  toggleVideo(): void {
    const store = useCallStore.getState();
    if (store.mediaState.screenSharing) {
      void this.stopScreenShare();
      return;
    }
    const next = !store.mediaState.videoEnabled;
    if (next && (!store.localStream || store.localStream.getVideoTracks().length === 0)) {
      void this.requestMediaAccess('video');
      return;
    }
    store.localStream?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    store.setMediaState({ videoEnabled: next });
    if (store.activeCall) {
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...store.mediaState,
        videoEnabled: next,
      });
    }
  }

  async toggleScreenShare(): Promise<void> {
    const store = useCallStore.getState();
    if (!store.activeCall) return;

    if (store.mediaState.screenSharing) {
      await this.stopScreenShare();
      return;
    }
    if (!canScreenShare()) {
      toast.info('Screen sharing is supported on desktop browsers (mobile browsers block screen capture).');
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screen.getVideoTracks()[0];
      if (!screenTrack) return;
      this.screenStream = screen;
      screenTrack.onended = () => {
        void this.stopScreenShare();
      };

      const audioTracks = store.localStream?.getAudioTracks() ?? [];
      const combined = new MediaStream([...audioTracks, screenTrack]);
      store.setLocalStream(combined);

      let needsRenegotiation = false;
      for (const pc of this.pcs.values()) {
        const sender =
          pc.getSenders().find((s) => s.track?.kind === 'video') ??
          pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender;
        if (sender) {
          await sender.replaceTrack(screenTrack).catch(() => undefined);
        } else {
          pc.addTrack(screenTrack, combined);
          needsRenegotiation = true;
        }
      }

      const nextMedia = { ...store.mediaState, screenSharing: true };
      store.setMediaState(nextMedia);
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...nextMedia,
      });
      if (needsRenegotiation) {
        await this.renegotiateAllPeers(store.activeCall.callId);
      }
    } catch (err: unknown) {
      const errName =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name ?? '')
          : '';
      if (errName === 'NotAllowedError' || errName === 'AbortError') {
        toast.info('Screen sharing canceled');
      } else {
        toast.error('Screen sharing is unavailable on this browser or device');
      }
    }
  }

  private async stopScreenShare(): Promise<void> {
    const store = useCallStore.getState();
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.screenStream = null;

    const audioTracks = store.localStream?.getAudioTracks() ?? [];
    const liveCamera =
      this.cameraTrack && this.cameraTrack.readyState === 'live' ? this.cameraTrack : null;
    if (liveCamera) {
      liveCamera.enabled = store.mediaState.videoEnabled;
      store.setLocalStream(new MediaStream([...audioTracks, liveCamera]));
    } else {
      this.cameraTrack = null;
      store.setLocalStream(audioTracks.length > 0 ? new MediaStream(audioTracks) : null);
    }

    for (const pc of this.pcs.values()) {
      const sender =
        pc.getSenders().find((s) => s.track?.kind === 'video') ??
        pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender;
      if (sender) {
        await sender.replaceTrack(liveCamera).catch(() => undefined);
      }
    }

    const nextMedia = {
      ...store.mediaState,
      screenSharing: false,
      videoEnabled: Boolean(liveCamera && store.mediaState.videoEnabled),
    };
    store.setMediaState(nextMedia);
    if (store.activeCall) {
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...nextMedia,
      });
    }
  }

  sendCollab(kind: 'stroke', payload: StrokePayload): void;
  sendCollab(kind: 'clear', payload: Record<string, unknown>): void;
  sendCollab(kind: 'note', payload: NotePayload): void;
  sendCollab(kind: 'reaction', payload: { emoji: string }): void;
  sendCollab(kind: 'hand', payload: { raised: boolean }): void;
  sendCollab(
    kind: 'caption',
    payload: { id: string; text: string; lang: string; isFinal: boolean },
  ): void;
  sendCollab(
    kind: CallCollabInput['kind'],
    payload:
      | StrokePayload
      | Record<string, unknown>
      | NotePayload
      | { emoji: string }
      | { raised: boolean }
      | { id: string; text: string; lang: string; isFinal: boolean },
  ): void {
    const call = useCallStore.getState().activeCall;
    if (!call) return;

    this.handleCollabPayload(kind, payload);

    const frame = JSON.stringify({ kind, payload });
    let usedRelay = false;
    const myId = useAuth.getState().user?.id ?? '';
    for (const p of call.participants) {
      if (p.userId === myId) continue;
      const dc = this.dataChannels.get(p.userId);
      if (dc && dc.readyState === 'open') {
        dc.send(frame);
      } else {
        usedRelay = true;
      }
    }
    if (usedRelay || call.participants.length <= 1) {
      const msg = { callId: call.callId, kind, payload } as CallCollabInput;
      getSocket().emit('call:collab', msg);
    }
  }

  async getCallDiagnostics(): Promise<{
    activeSpeakerId: string | null;
    networkQuality: 'good' | 'fair' | 'poor';
  }> {
    let bestId: string | null = null;
    let bestLevel = 0.02;
    let worstRttMs = 0;
    let totalLost = 0;

    for (const [peerId, pc] of this.pcs.entries()) {
      try {
        const stats = await pc.getStats();
        stats.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.kind === 'audio') {
            const level = typeof report.audioLevel === 'number' ? report.audioLevel : 0;
            if (level > bestLevel) {
              bestLevel = level;
              bestId = peerId;
            }
            if (typeof report.packetsLost === 'number') {
              totalLost += report.packetsLost;
            }
          } else if (report.type === 'media-source' && report.kind === 'audio') {
            const level = typeof report.audioLevel === 'number' ? report.audioLevel : 0;
            if (level > bestLevel) {
              bestLevel = level;
              bestId = 'me';
            }
          } else if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            if (typeof report.currentRoundTripTime === 'number') {
              worstRttMs = Math.max(worstRttMs, report.currentRoundTripTime * 1000);
            }
          }
        });
      } catch {
        // Ignore stats failures while closing.
      }
    }

    const networkQuality: 'good' | 'fair' | 'poor' =
      worstRttMs > 400 || totalLost > 80 ? 'poor' : worstRttMs > 180 || totalLost > 25 ? 'fair' : 'good';
    return { activeSpeakerId: bestId, networkQuality };
  }

  async switchAudioInput(deviceId: string): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { ...AUDIO_CONSTRAINTS, deviceId: { exact: deviceId } },
        video: false,
      });
      const newTrack = stream.getAudioTracks()[0];
      if (!newTrack) return;
      const store = useCallStore.getState();
      const current = store.localStream;
      if (current) {
        for (const old of current.getAudioTracks()) {
          current.removeTrack(old);
          old.stop();
        }
        current.addTrack(newTrack);
        newTrack.enabled = store.mediaState.audioEnabled;
        store.setLocalStream(new MediaStream(current.getTracks()));
      }
      for (const pc of this.pcs.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (sender) await sender.replaceTrack(newTrack);
      }
    } catch {
      toast.error('Could not switch microphone');
    }
  }

  private stopActiveVideoTracks(): void {
    const store = useCallStore.getState();
    const seen = new Set<MediaStreamTrack>();
    for (const t of store.localStream?.getVideoTracks() ?? []) {
      if (!seen.has(t)) {
        seen.add(t);
        t.stop();
      }
    }
    if (this.cameraTrack && !seen.has(this.cameraTrack)) {
      this.cameraTrack.stop();
    }
    this.cameraTrack = null;
  }

  private async replaceLocalVideoTrack(
    newTrack: MediaStreamTrack,
    resolvedFacing: 'user' | 'environment',
  ): Promise<void> {
    const store = useCallStore.getState();
    newTrack.enabled = true;
    this.cameraTrack = newTrack;

    const audioTracks = store.localStream?.getAudioTracks() ?? [];
    const combined = new MediaStream([...audioTracks, newTrack]);
    store.setLocalStream(combined);
    store.setFacingMode(resolvedFacing);
    store.setMediaError(null);

    const nextMedia = {
      ...store.mediaState,
      videoEnabled: true,
      screenSharing: false,
    };
    store.setMediaState(nextMedia);

    let needsRenegotiation = false;
    for (const pc of this.pcs.values()) {
      const sender =
        pc.getSenders().find((s) => s.track?.kind === 'video') ??
        pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender;
      if (sender) {
        await sender.replaceTrack(newTrack).catch(() => undefined);
      } else {
        pc.addTrack(newTrack, combined);
        needsRenegotiation = true;
      }
    }

    if (store.activeCall) {
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...nextMedia,
      });
      if (needsRenegotiation) {
        await this.renegotiateAllPeers(store.activeCall.callId);
      }
    }
  }

  private resolveTrackFacing(
    track: MediaStreamTrack,
    fallback: 'user' | 'environment',
  ): 'user' | 'environment' {
    const raw = track.getSettings?.().facingMode;
    if (raw === 'environment' || raw === 'user') return raw;
    if (/back|rear|environment/i.test(track.label)) return 'environment';
    if (/front|user/i.test(track.label)) return 'user';
    return fallback;
  }

  private async rollbackCamera(
    prevDeviceId: string | undefined,
    prevFacing: 'user' | 'environment',
  ): Promise<void> {
    const attempts: MediaStreamConstraints[] = [
      {
        audio: false,
        video: prevDeviceId ? { deviceId: { ideal: prevDeviceId } } : { facingMode: prevFacing },
      },
      { audio: false, video: true },
    ];
    for (const constraints of attempts) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        const track = stream.getVideoTracks()[0];
        if (track) {
          await this.replaceLocalVideoTrack(track, prevFacing);
          return;
        }
      } catch {
        // Try fallback constraint.
      }
    }
    const store = useCallStore.getState();
    const audioTracks = store.localStream?.getAudioTracks() ?? [];
    store.setLocalStream(audioTracks.length > 0 ? new MediaStream(audioTracks) : null);
    store.setMediaState({ videoEnabled: false, screenSharing: false });
  }

  async flipCamera(): Promise<boolean> {
    if (this.switchingCamera || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    this.switchingCamera = true;
    const store = useCallStore.getState();
    const prevFacing = store.facingMode;
    const nextFacing: 'user' | 'environment' = prevFacing === 'user' ? 'environment' : 'user';
    const prevTrack = store.localStream?.getVideoTracks()[0] ?? this.cameraTrack;
    const prevDeviceId = prevTrack?.getSettings?.().deviceId;

    try {
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
        this.screenStream = null;
      }

      // Stop active camera track FIRST — Android Camera2 HAL allows only one open camera track.
      this.stopActiveVideoTracks();

      const exactAttempts: MediaStreamConstraints[] = [
        {
          audio: false,
          video: { facingMode: { exact: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        },
        { audio: false, video: { facingMode: { exact: nextFacing } } },
      ];

      for (const constraints of exactAttempts) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          const track = stream.getVideoTracks()[0];
          if (track) {
            const resolved = this.resolveTrackFacing(track, nextFacing);
            await this.replaceLocalVideoTrack(track, resolved);
            return true;
          }
        } catch {
          // Proceed to next strategy.
        }
      }

      if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = allDevices.filter((d) => d.kind === 'videoinput' && d.deviceId);
          const alternates = videoInputs.filter((d) => d.deviceId !== prevDeviceId);
          const labelRegex = nextFacing === 'environment' ? /back|rear|environment/i : /front|user/i;
          const candidate = alternates.find((d) => labelRegex.test(d.label)) ?? alternates[0];
          if (candidate) {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { deviceId: { exact: candidate.deviceId } },
            });
            const track = stream.getVideoTracks()[0];
            if (track) {
              const resolved = this.resolveTrackFacing(track, nextFacing);
              await this.replaceLocalVideoTrack(track, resolved);
              return true;
            }
          }
        } catch {
          // Fall through to ideal facingMode attempt.
        }
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: nextFacing } },
        });
        const track = stream.getVideoTracks()[0];
        if (track) {
          const nextDeviceId = track.getSettings?.().deviceId;
          const nextSettingFacing = track.getSettings?.().facingMode;
          if (
            (nextDeviceId && prevDeviceId && nextDeviceId !== prevDeviceId) ||
            nextSettingFacing === nextFacing
          ) {
            const resolved = this.resolveTrackFacing(track, nextFacing);
            await this.replaceLocalVideoTrack(track, resolved);
            return true;
          }
          track.stop();
        }
      } catch {
        // Fall through to rollback.
      }

      await this.rollbackCamera(prevDeviceId, prevFacing);
      toast.info('No secondary camera available on this device');
      return false;
    } finally {
      this.switchingCamera = false;
    }
  }

  async switchVideoInput(deviceId: string): Promise<void> {
    if (this.switchingCamera || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    this.switchingCamera = true;
    const store = useCallStore.getState();
    const prevFacing = store.facingMode;
    const prevTrack = store.localStream?.getVideoTracks()[0] ?? this.cameraTrack;
    const prevDeviceId = prevTrack?.getSettings?.().deviceId;

    try {
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
        this.screenStream = null;
      }

      // Stop active camera track FIRST — Android Camera2 HAL rejects concurrent camera opens.
      this.stopActiveVideoTracks();

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { deviceId: { exact: deviceId } },
      });
      const newTrack = stream.getVideoTracks()[0];
      if (!newTrack) {
        await this.rollbackCamera(prevDeviceId, prevFacing);
        toast.error('Could not switch camera');
        return;
      }
      const resolvedFacing = this.resolveTrackFacing(newTrack, prevFacing);
      await this.replaceLocalVideoTrack(newTrack, resolvedFacing);
    } catch {
      await this.rollbackCamera(prevDeviceId, prevFacing);
      toast.error('Could not switch camera');
    } finally {
      this.switchingCamera = false;
    }
  }

  cleanup(): void {
    stopAllRingtones();
    this.attemptId += 1;
    this.joiningCallId = null;
    this.switchingCamera = false;
    const store = useCallStore.getState();
    store.localStream?.getTracks().forEach((t) => t.stop());
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.screenStream = null;
    this.cameraTrack = null;

    for (const dc of this.dataChannels.values()) dc.close();
    this.dataChannels.clear();
    for (const pc of this.pcs.values()) pc.close();
    this.pcs.clear();
    this.iceQueue.clear();
    this.remoteTrackStreams.clear();
    this.pendingRenegotiations.clear();
    this.iceRestartAttempts.clear();
    for (const timer of this.iceDisconnectTimers.values()) clearTimeout(timer);
    this.iceDisconnectTimers.clear();
    store.resetCall();
  }
}

export const callManager = new RelayCallManager();
