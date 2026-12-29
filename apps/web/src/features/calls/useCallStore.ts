'use client';

import type { ActiveCallDTO, CallKind, CallMediaStateDTO, CallParticipantDTO } from '@chat/shared';
import { create } from 'zustand';

export interface StrokePayload {
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
}

export interface NotePayload {
  text: string;
  language: string;
}

export interface CallReactionBurst {
  id: string;
  emoji: string;
  fromUserId: string;
}

export interface CallCaptionItem {
  id: string;
  fromUserId: string;
  text: string;
  lang: string;
  translatedText?: string;
  translatedLang?: string;
  isFinal: boolean;
  at: number;
}

interface CallStoreState {
  incomingCall: ActiveCallDTO | null;
  activeCall: ActiveCallDTO | null;
  activeCallsByConv: Record<string, ActiveCallDTO>;
  localStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  mediaState: CallMediaStateDTO;
  facingMode: 'user' | 'environment';
  minimized: boolean;
  collabOpen: boolean;
  strokes: StrokePayload[];
  note: NotePayload;
  floatingReactions: CallReactionBurst[];
  raisedHands: Record<string, boolean>;
  captions: CallCaptionItem[];
  statusText: string;
  mediaError: 'denied' | 'gesture_required' | 'unavailable' | null;

  setIncomingCall: (call: ActiveCallDTO | null) => void;
  setActiveCall: (call: ActiveCallDTO | null) => void;
  setConversationActiveCall: (conversationId: string, call: ActiveCallDTO | null) => void;
  updateParticipantJoined: (participant: CallParticipantDTO, participants: CallParticipantDTO[]) => void;
  updateParticipantLeft: (userId: string) => void;
  updateParticipantMedia: (userId: string, state: CallMediaStateDTO) => void;
  setLocalStream: (stream: MediaStream | null) => void;
  setRemoteStream: (userId: string, stream: MediaStream) => void;
  removeRemoteStream: (userId: string) => void;
  setMediaState: (partial: Partial<CallMediaStateDTO>) => void;
  setFacingMode: (facingMode: 'user' | 'environment') => void;
  setMinimized: (minimized: boolean) => void;
  setCollabOpen: (open: boolean) => void;
  addStroke: (stroke: StrokePayload) => void;
  clearStrokes: () => void;
  setNote: (note: NotePayload) => void;
  addFloatingReaction: (emoji: string, fromUserId: string) => void;
  removeFloatingReaction: (id: string) => void;
  setHandRaised: (userId: string, raised: boolean) => void;
  addCaption: (caption: CallCaptionItem) => void;
  updateCaptionTranslation: (id: string, translatedText: string, translatedLang: string) => void;
  setStatusText: (text: string) => void;
  setMediaError: (err: 'denied' | 'gesture_required' | 'unavailable' | null) => void;
  resetCall: () => void;
}

const DEFAULT_MEDIA: CallMediaStateDTO = {
  audioEnabled: true,
  videoEnabled: true,
  screenSharing: false,
};

export const useCallStore = create<CallStoreState>((set) => ({
  incomingCall: null,
  activeCall: null,
  activeCallsByConv: {},
  localStream: null,
  remoteStreams: {},
  mediaState: { ...DEFAULT_MEDIA },
  facingMode: 'user',
  minimized: false,
  collabOpen: false,
  strokes: [],
  note: { text: '// Shared call notes\n', language: 'ts' },
  floatingReactions: [],
  raisedHands: {},
  captions: [],
  statusText: '',
  mediaError: null,

  setIncomingCall: (incomingCall) => set({ incomingCall }),
  setActiveCall: (activeCall) => set({ activeCall }),
  setConversationActiveCall: (conversationId, call) =>
    set((s) => {
      const next = { ...s.activeCallsByConv };
      if (call) {
        next[conversationId] = call;
      } else {
        delete next[conversationId];
      }
      return { activeCallsByConv: next };
    }),
  updateParticipantJoined: (participant, participants) =>
    set((s) => {
      const joinedIds = new Set(participants.map((p) => p.userId));
      const convId = s.activeCall?.conversationId;
      const existingConvCall = convId ? s.activeCallsByConv[convId] : undefined;
      const nextByConv =
        convId && existingConvCall
          ? {
              ...s.activeCallsByConv,
              [convId]: {
                ...existingConvCall,
                participants,
                connectedAt: existingConvCall.connectedAt ?? new Date().toISOString(),
                ringingTargets: existingConvCall.ringingTargets?.filter(
                  (t) => !joinedIds.has(t.userId),
                ),
              },
            }
          : s.activeCallsByConv;
      return s.activeCall
        ? {
            activeCallsByConv: nextByConv,
            activeCall: {
              ...s.activeCall,
              participants,
              connectedAt: s.activeCall.connectedAt ?? new Date().toISOString(),
              ringingTargets: s.activeCall.ringingTargets?.filter(
                (t) => !joinedIds.has(t.userId),
              ),
            },
            statusText: participants.length > 1 ? 'Connected' : s.statusText,
          }
        : s.incomingCall && s.incomingCall.participants.some((p) => p.userId === participant.userId)
          ? s
          : s;
    }),
  updateParticipantLeft: (userId) =>
    set((s) => {
      const nextStreams = { ...s.remoteStreams };
      delete nextStreams[userId];
      return {
        remoteStreams: nextStreams,
        activeCall: s.activeCall
          ? {
              ...s.activeCall,
              participants: s.activeCall.participants.filter((p) => p.userId !== userId),
            }
          : null,
      };
    }),
  updateParticipantMedia: (userId, state) =>
    set((s) => ({
      activeCall: s.activeCall
        ? {
            ...s.activeCall,
            participants: s.activeCall.participants.map((p) =>
              p.userId === userId ? { ...p, mediaState: state } : p,
            ),
          }
        : null,
    })),
  setLocalStream: (localStream) => set({ localStream }),
  setRemoteStream: (userId, stream) =>
    set((s) => ({ remoteStreams: { ...s.remoteStreams, [userId]: stream } })),
  removeRemoteStream: (userId) =>
    set((s) => {
      const next = { ...s.remoteStreams };
      delete next[userId];
      return { remoteStreams: next };
    }),
  setMediaState: (partial) => set((s) => ({ mediaState: { ...s.mediaState, ...partial } })),
  setFacingMode: (facingMode) => set({ facingMode }),
  setMinimized: (minimized) => set({ minimized }),
  setCollabOpen: (collabOpen) => set({ collabOpen }),
  addStroke: (stroke) => set((s) => ({ strokes: [...s.strokes.slice(-500), stroke] })),
  clearStrokes: () => set({ strokes: [] }),
  setNote: (note) => set({ note }),
  addFloatingReaction: (emoji, fromUserId) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ floatingReactions: [...s.floatingReactions.slice(-12), { id, emoji, fromUserId }] }));
    setTimeout(() => {
      set((s) => ({ floatingReactions: s.floatingReactions.filter((r) => r.id !== id) }));
    }, 2800);
  },
  removeFloatingReaction: (id) =>
    set((s) => ({ floatingReactions: s.floatingReactions.filter((r) => r.id !== id) })),
  setHandRaised: (userId, raised) =>
    set((s) => {
      const next = { ...s.raisedHands };
      if (raised) next[userId] = true;
      else delete next[userId];
      return { raisedHands: next };
    }),
  addCaption: (caption) =>
    set((s) => {
      const idx = s.captions.findIndex((c) => c.id === caption.id);
      if (idx !== -1) {
        const next = [...s.captions];
        next[idx] = { ...next[idx]!, ...caption };
        return { captions: next.slice(-6) };
      }
      return { captions: [...s.captions.slice(-5), caption] };
    }),
  updateCaptionTranslation: (id, translatedText, translatedLang) =>
    set((s) => ({
      captions: s.captions.map((c) =>
        c.id === id ? { ...c, translatedText, translatedLang } : c,
      ),
    })),
  setStatusText: (statusText) => set({ statusText }),
  setMediaError: (mediaError) => set({ mediaError }),
  resetCall: () =>
    set({
      activeCall: null,
      incomingCall: null,
      localStream: null,
      remoteStreams: {},
      mediaState: { ...DEFAULT_MEDIA },
      facingMode: 'user',
      minimized: false,
      collabOpen: false,
      strokes: [],
      note: { text: '// Shared call notes\n', language: 'ts' },
      floatingReactions: [],
      raisedHands: {},
      captions: [],
      statusText: '',
      mediaError: null,
    }),
}));

export function getInitialMediaState(kind: CallKind): CallMediaStateDTO {
  return {
    audioEnabled: true,
    videoEnabled: kind === 'video',
    screenSharing: false,
  };
}
