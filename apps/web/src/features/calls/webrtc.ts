'use client';

import type { ActiveCallDTO, CallCollabInput, CallKind, IceServerDTO } from '@chat/shared';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import { getInitialMediaState, useCallStore, type NotePayload, type StrokePayload } from './useCallStore';

class RelayCallManager {
  private pcs = new Map<string, RTCPeerConnection>();
  private dataChannels = new Map<string, RTCDataChannel>();
  private iceQueue = new Map<string, RTCIceCandidateInit[]>();
  private iceServers: IceServerDTO[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  private cameraTrack: MediaStreamTrack | null = null;
  private screenStream: MediaStream | null = null;
  private attemptId = 0;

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

  private async acquireLocalMedia(kind: CallKind): Promise<MediaStream | null> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return null;
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video:
          kind === 'video'
            ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
            : false,
      });
    } catch {
      if (kind === 'video') {
        // Fallback to audio-only when camera is unavailable.
        try {
          return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  private handleCollabPayload(kind: 'stroke' | 'clear' | 'note', payload: unknown): void {
    const store = useCallStore.getState();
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
    }
  }

  private wireDataChannel(peerId: string, dc: RTCDataChannel): void {
    this.dataChannels.set(peerId, dc);
    dc.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          kind: 'stroke' | 'clear' | 'note';
          payload: unknown;
        };
        this.handleCollabPayload(msg.kind, msg.payload);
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

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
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
      const stream = ev.streams[0];
      if (stream) {
        useCallStore.getState().setRemoteStream(peerId, stream);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        useCallStore.getState().setStatusText('Connected');
      } else if (pc.connectionState === 'connecting') {
        useCallStore.getState().setStatusText('Connecting…');
      } else if (pc.connectionState === 'failed') {
        useCallStore.getState().setStatusText('Reconnecting…');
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

  async startCall(conversationId: string, kind: CallKind): Promise<void> {
    const store = useCallStore.getState();
    if (store.activeCall) {
      toast.info('You are already in a call');
      return;
    }

    const myAttempt = ++this.attemptId;
    await this.fetchIceServers();
    if (this.attemptId !== myAttempt) return;
    const localStream = await this.acquireLocalMedia(kind);
    if (this.attemptId !== myAttempt) {
      localStream?.getTracks().forEach((t) => t.stop());
      return;
    }
    this.cameraTrack = localStream?.getVideoTracks()[0] ?? null;

    const initialMedia = getInitialMediaState(kind);
    if (!this.cameraTrack) initialMedia.videoEnabled = false;
    store.setLocalStream(localStream);
    store.setMediaState(initialMedia);
    store.setStatusText('Calling…');

    const socket = getSocket();
    socket.timeout(10_000).emit('call:invite', { conversationId, kind }, (err, res) => {
      if (this.attemptId !== myAttempt) return;
      if (err || !res || !res.ok) {
        this.cleanup();
        toast.error(res && !res.ok && res.error === 'CALL_FULL' ? 'Call is full (max 4)' : 'Could not start call');
        return;
      }
      store.setActiveCall(res.call);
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
      }
    });
  }

  async acceptCall(call: ActiveCallDTO): Promise<void> {
    const store = useCallStore.getState();
    store.setIncomingCall(null);

    const myAttempt = ++this.attemptId;
    await this.fetchIceServers();
    if (this.attemptId !== myAttempt) return;
    const localStream = await this.acquireLocalMedia(call.kind);
    if (this.attemptId !== myAttempt) {
      localStream?.getTracks().forEach((t) => t.stop());
      return;
    }
    this.cameraTrack = localStream?.getVideoTracks()[0] ?? null;

    const initialMedia = getInitialMediaState(call.kind);
    if (!this.cameraTrack) initialMedia.videoEnabled = false;
    store.setLocalStream(localStream);
    store.setMediaState(initialMedia);
    store.setStatusText('Connecting…');

    const socket = getSocket();
    socket.timeout(10_000).emit('call:accept', { callId: call.callId }, (err, res) => {
      if (this.attemptId !== myAttempt) return;
      if (err || !res || !res.ok) {
        this.cleanup();
        toast.error(res && !res.ok && res.error === 'CALL_FULL' ? 'Call is full (max 4)' : 'Could not join call');
        return;
      }
      store.setActiveCall(res.call);
      store.setStatusText('Connecting…');
      // Deterministic offer rule avoids SDP glare across 2-4 mesh peers.
      const myId = useAuth.getState().user?.id ?? '';
      for (const peer of res.call.participants) {
        if (peer.userId === myId) continue;
        if (myId < peer.userId) {
          void this.initiateOffer(res.call.callId, peer.userId);
        } else {
          this.createPeerConnection(res.call.callId, peer.userId);
        }
      }
    });
  }

  rejectCall(callId: string): void {
    getSocket().emit('call:reject', { callId, reason: 'declined' });
    useCallStore.getState().setIncomingCall(null);
  }

  endCall(): void {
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
    useCallStore.getState().updateParticipantLeft(userId);
  }

  async onOffer(callId: string, fromUserId: string, sdp: RTCSessionDescriptionInit): Promise<void> {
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
  }

  async onAnswer(fromUserId: string, sdp: RTCSessionDescriptionInit): Promise<void> {
    const pc = this.pcs.get(fromUserId);
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    await this.flushIceQueue(fromUserId, pc);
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

  onRemoteCollab(kind: 'stroke' | 'clear' | 'note', payload: unknown): void {
    this.handleCollabPayload(kind, payload);
  }

  toggleAudio(): void {
    const store = useCallStore.getState();
    const next = !store.mediaState.audioEnabled;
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
    const next = !store.mediaState.videoEnabled;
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
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screen.getVideoTracks()[0];
      if (!screenTrack) return;
      this.screenStream = screen;
      screenTrack.onended = () => {
        void this.stopScreenShare();
      };
      let replaced = false;
      for (const pc of this.pcs.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(screenTrack);
          replaced = true;
        }
      }
      if (!replaced && this.pcs.size > 0) {
        toast.info('Screen sharing requires an active video call');
        screenTrack.stop();
        this.screenStream = null;
        return;
      }
      store.setMediaState({ screenSharing: true });
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...store.mediaState,
        screenSharing: true,
      });
    } catch {
      toast.error('Screen sharing canceled');
    }
  }

  private async stopScreenShare(): Promise<void> {
    const store = useCallStore.getState();
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.screenStream = null;
    if (this.cameraTrack) {
      for (const pc of this.pcs.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(this.cameraTrack);
      }
    }
    store.setMediaState({ screenSharing: false });
    if (store.activeCall) {
      getSocket().emit('call:media-state', {
        callId: store.activeCall.callId,
        ...store.mediaState,
        screenSharing: false,
      });
    }
  }

  sendCollab(kind: 'stroke', payload: StrokePayload): void;
  sendCollab(kind: 'clear', payload: Record<string, unknown>): void;
  sendCollab(kind: 'note', payload: NotePayload): void;
  sendCollab(
    kind: CallCollabInput['kind'],
    payload: StrokePayload | Record<string, unknown> | NotePayload,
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

  cleanup(): void {
    this.attemptId += 1;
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
    store.resetCall();
  }
}

export const callManager = new RelayCallManager();
