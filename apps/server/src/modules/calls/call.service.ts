import crypto from 'node:crypto';
import type {
  ActiveCallDTO,
  CallKind,
  CallMediaStateDTO,
  CallParticipantDTO,
} from '@chat/shared';
import type { StorageService } from '../../lib/storage.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { MessageService } from '../messages/message.service.js';
import { User } from '../users/user.model.js';

export const MAX_CALL_PARTICIPANTS = 4;
const RING_TIMEOUT_MS = 45_000;

interface InternalCall {
  callId: string;
  conversationId: string;
  kind: CallKind;
  initiatorId: string;
  participants: Map<string, CallParticipantDTO>;
  invitedIds: Set<string>;
  everConnected: boolean;
  startedAt: Date;
  connectedAt: Date | null;
  ringTimer: ReturnType<typeof setTimeout> | null;
  finalized: boolean;
}

export interface CallServiceDeps {
  emitter: RealtimeEmitter;
  messageService: MessageService;
  storage?: StorageService;
  onCallInvite?: (call: ActiveCallDTO, recipientIds: string[]) => void | Promise<void>;
}

export interface CallService {
  getActiveForConversation(conversationId: string): ActiveCallDTO | null;
  inviteOrJoin(
    actorId: string,
    conversationId: string,
    kind: CallKind,
  ): Promise<{ ok: true; call: ActiveCallDTO; joinedExisting: boolean } | { ok: false; error: string }>;
  acceptOrJoin(
    actorId: string,
    callId: string,
  ): Promise<
    | { ok: true; call: ActiveCallDTO; participant: CallParticipantDTO; newlyJoined: boolean }
    | { ok: false; error: string }
  >;
  reject(actorId: string, callId: string): Promise<void>;
  leave(actorId: string, callId: string): Promise<void>;
  leaveByConversation(conversationId: string, userId: string): Promise<void>;
  handleUserDisconnect(userId: string): Promise<void>;
  assertParticipant(callId: string, userId: string, peerUserId?: string): InternalCall | null;
  updateMediaState(
    userId: string,
    callId: string,
    mediaState: CallMediaStateDTO,
  ): { call: ActiveCallDTO; recipients: string[] } | null;
  getCallRecipients(callId: string, excludeUserId: string): string[];
  stopAllTimers(): void;
}

function toDTO(call: InternalCall): ActiveCallDTO {
  return {
    callId: call.callId,
    conversationId: call.conversationId,
    kind: call.kind,
    initiatorId: call.initiatorId,
    participants: Array.from(call.participants.values()),
    startedAt: call.startedAt.toISOString(),
    connectedAt: call.connectedAt ? call.connectedAt.toISOString() : null,
    maxParticipants: MAX_CALL_PARTICIPANTS,
  };
}

export function createCallService({
  emitter,
  messageService,
  storage,
  onCallInvite,
}: CallServiceDeps): CallService {
  const callsById = new Map<string, InternalCall>();
  const callIdByConv = new Map<string, string>();
  const callIdsByUser = new Map<string, Set<string>>();

  function trackUser(userId: string, callId: string): void {
    let set = callIdsByUser.get(userId);
    if (!set) {
      set = new Set();
      callIdsByUser.set(userId, set);
    }
    set.add(callId);
  }

  function untrackUser(userId: string, callId: string): void {
    const set = callIdsByUser.get(userId);
    if (!set) return;
    set.delete(callId);
    if (set.size === 0) callIdsByUser.delete(userId);
  }

  function clearRingTimer(call: InternalCall): void {
    if (call.ringTimer) {
      clearTimeout(call.ringTimer);
      call.ringTimer = null;
    }
  }

  async function isActiveMember(conversationId: string, userId: string): Promise<boolean> {
    const conv = await Conversation.findOne(
      { _id: conversationId, 'members.userId': userId },
      { isEphemeralRoom: 1, expiresAt: 1 },
    ).lean();
    if (!conv) return false;
    if (conv.isEphemeralRoom && conv.expiresAt && conv.expiresAt.getTime() <= Date.now()) {
      return false;
    }
    return true;
  }

  async function loadParticipant(userId: string, kind: CallKind): Promise<CallParticipantDTO> {
    const user = await User.findById(userId, { name: 1, avatarKey: 1 }).lean();
    const avatarUrl =
      user?.avatarKey && storage ? await storage.getDownloadUrl(user.avatarKey) : null;
    return {
      userId,
      name: user?.name ?? 'User',
      avatarUrl,
      mediaState: {
        audioEnabled: true,
        videoEnabled: kind === 'video',
        screenSharing: false,
      },
    };
  }

  async function finalizeCall(
    call: InternalCall,
    reason: 'ended' | 'declined' | 'missed',
    finalParticipantIds: string[],
  ): Promise<void> {
    if (call.finalized) return;
    call.finalized = true;
    clearRingTimer(call);
    callsById.delete(call.callId);
    if (callIdByConv.get(call.conversationId) === call.callId) {
      callIdByConv.delete(call.conversationId);
    }
    for (const uid of call.participants.keys()) {
      untrackUser(uid, call.callId);
    }

    const durationSec = call.connectedAt
      ? Math.max(0, Math.round((Date.now() - call.connectedAt.getTime()) / 1000))
      : 0;
    const status = call.everConnected ? 'completed' : reason === 'declined' ? 'declined' : 'missed';

    emitter.toConversation(call.conversationId, 'call:ended', {
      callId: call.callId,
      conversationId: call.conversationId,
      reason,
    });

    const label = call.kind === 'video' ? 'Video call' : 'Voice call';
    const text =
      status === 'completed'
        ? `${label} · ${Math.floor(durationSec / 60)}:${String(durationSec % 60).padStart(2, '0')}`
        : status === 'declined'
          ? `Declined ${label.toLowerCase()}`
          : `Missed ${label.toLowerCase()}`;

    try {
      const { message, created } = await messageService.create({
        conversationId: call.conversationId,
        senderId: call.initiatorId,
        clientId: crypto.randomUUID(),
        text,
        type: 'call',
        callInfo: {
          callId: call.callId,
          kind: call.kind,
          status,
          durationSec,
          participantIds: Array.from(new Set(finalParticipantIds)),
        },
      });
      if (created) {
        emitter.toConversation(call.conversationId, 'message:new', message);
      }
    } catch {
      // Conversation may have been deleted while call ended.
    }
  }

  function getActiveForConversation(conversationId: string): ActiveCallDTO | null {
    const callId = callIdByConv.get(conversationId);
    if (!callId) return null;
    const call = callsById.get(callId);
    return call && !call.finalized ? toDTO(call) : null;
  }

  async function inviteOrJoin(
    actorId: string,
    conversationId: string,
    kind: CallKind,
  ): Promise<{ ok: true; call: ActiveCallDTO; joinedExisting: boolean } | { ok: false; error: string }> {
    const existingId = callIdByConv.get(conversationId);
    if (existingId) {
      const res = await acceptOrJoin(actorId, existingId);
      if (!res.ok) return res;
      return { ok: true, call: res.call, joinedExisting: true };
    }

    const conv = await Conversation.findById(conversationId, {
      members: 1,
      isEphemeralRoom: 1,
      expiresAt: 1,
    }).lean();
    if (!conv) return { ok: false, error: 'NOT_FOUND' };
    if (conv.isEphemeralRoom && conv.expiresAt && conv.expiresAt.getTime() <= Date.now()) {
      return { ok: false, error: 'ROOM_EXPIRED' };
    }

    const memberIds = conv.members.map((m) => m.userId.toString());
    if (!memberIds.includes(actorId)) return { ok: false, error: 'FORBIDDEN' };

    const otherIds = memberIds.filter((id) => id !== actorId);
    const participant = await loadParticipant(actorId, kind);

    // Re-check synchronously after awaits so concurrent invites cannot orphan a call.
    const racedId = callIdByConv.get(conversationId);
    if (racedId) {
      const res = await acceptOrJoin(actorId, racedId);
      if (!res.ok) return res;
      return { ok: true, call: res.call, joinedExisting: true };
    }

    const callId = crypto.randomUUID();
    const call: InternalCall = {
      callId,
      conversationId,
      kind,
      initiatorId: actorId,
      participants: new Map([[actorId, participant]]),
      invitedIds: new Set(otherIds),
      everConnected: false,
      startedAt: new Date(),
      connectedAt: null,
      ringTimer: null,
      finalized: false,
    };

    call.ringTimer = setTimeout(() => {
      if (!call.finalized && !call.everConnected) {
        void finalizeCall(call, 'missed', Array.from(call.participants.keys()));
      }
    }, RING_TIMEOUT_MS);
    call.ringTimer.unref?.();

    callsById.set(callId, call);
    callIdByConv.set(conversationId, callId);
    trackUser(actorId, callId);

    const dto = toDTO(call);
    for (const recipientId of otherIds) {
      emitter.toUser(recipientId, 'call:incoming', dto);
    }
    if (onCallInvite && otherIds.length > 0) {
      Promise.resolve(onCallInvite(dto, otherIds)).catch(() => undefined);
    }

    return { ok: true, call: dto, joinedExisting: false };
  }

  async function acceptOrJoin(
    actorId: string,
    callId: string,
  ): Promise<
    | { ok: true; call: ActiveCallDTO; participant: CallParticipantDTO; newlyJoined: boolean }
    | { ok: false; error: string }
  > {
    const call = callsById.get(callId);
    if (!call || call.finalized) {
      return { ok: false, error: 'CALL_ENDED' };
    }

    const allowed = await isActiveMember(call.conversationId, actorId);
    if (!allowed) {
      return { ok: false, error: 'FORBIDDEN' };
    }

    const existing = call.participants.get(actorId);
    if (existing) {
      return { ok: true, call: toDTO(call), participant: existing, newlyJoined: false };
    }

    if (call.participants.size >= MAX_CALL_PARTICIPANTS) {
      emitter.toUser(actorId, 'call:full', {
        callId: call.callId,
        conversationId: call.conversationId,
      });
      return { ok: false, error: 'CALL_FULL' };
    }

    const participant = await loadParticipant(actorId, call.kind);
    if (call.finalized) return { ok: false, error: 'CALL_ENDED' };
    if (call.participants.size >= MAX_CALL_PARTICIPANTS) {
      emitter.toUser(actorId, 'call:full', {
        callId: call.callId,
        conversationId: call.conversationId,
      });
      return { ok: false, error: 'CALL_FULL' };
    }

    call.participants.set(actorId, participant);
    call.invitedIds.delete(actorId);
    trackUser(actorId, call.callId);

    if (call.participants.size >= 2 && !call.everConnected) {
      call.everConnected = true;
      call.connectedAt = new Date();
      clearRingTimer(call);
    }

    const dto = toDTO(call);
    for (const peerId of call.participants.keys()) {
      if (peerId !== actorId) {
        emitter.toUser(peerId, 'call:participant-joined', {
          callId: call.callId,
          conversationId: call.conversationId,
          participant,
          participants: dto.participants,
        });
      }
    }

    return { ok: true, call: dto, participant, newlyJoined: true };
  }

  async function reject(actorId: string, callId: string): Promise<void> {
    const call = callsById.get(callId);
    if (!call || call.finalized) return;
    if (!call.invitedIds.has(actorId)) return;

    call.invitedIds.delete(actorId);
    if (!call.everConnected && call.invitedIds.size === 0) {
      await finalizeCall(call, 'declined', [call.initiatorId, actorId]);
    }
  }

  async function leave(actorId: string, callId: string): Promise<void> {
    const call = callsById.get(callId);
    if (!call || call.finalized) return;

    if (!call.participants.has(actorId)) return;
    const allIds = Array.from(call.participants.keys());
    call.participants.delete(actorId);
    untrackUser(actorId, call.callId);

    for (const peerId of call.participants.keys()) {
      emitter.toUser(peerId, 'call:participant-left', {
        callId: call.callId,
        conversationId: call.conversationId,
        userId: actorId,
      });
    }

    if (call.participants.size === 0 || (call.everConnected && call.participants.size <= 1)) {
      await finalizeCall(call, call.everConnected ? 'ended' : 'missed', allIds);
    }
  }

  async function leaveByConversation(conversationId: string, userId: string): Promise<void> {
    const callId = callIdByConv.get(conversationId);
    if (!callId) return;
    await leave(userId, callId);
  }

  async function handleUserDisconnect(userId: string): Promise<void> {
    const set = callIdsByUser.get(userId);
    if (!set || set.size === 0) return;
    for (const callId of Array.from(set)) {
      await leave(userId, callId);
    }
  }

  function assertParticipant(
    callId: string,
    userId: string,
    peerUserId?: string,
  ): InternalCall | null {
    const call = callsById.get(callId);
    if (!call || call.finalized) return null;
    if (!call.participants.has(userId)) return null;
    if (peerUserId && !call.participants.has(peerUserId)) return null;
    return call;
  }

  function updateMediaState(
    userId: string,
    callId: string,
    mediaState: CallMediaStateDTO,
  ): { call: ActiveCallDTO; recipients: string[] } | null {
    const call = assertParticipant(callId, userId);
    if (!call) return null;
    const participant = call.participants.get(userId);
    if (!participant) return null;
    participant.mediaState = mediaState;
    const recipients = Array.from(call.participants.keys()).filter((id) => id !== userId);
    return { call: toDTO(call), recipients };
  }

  function getCallRecipients(callId: string, excludeUserId: string): string[] {
    const call = callsById.get(callId);
    if (!call || call.finalized || !call.participants.has(excludeUserId)) return [];
    return Array.from(call.participants.keys()).filter((id) => id !== excludeUserId);
  }

  function stopAllTimers(): void {
    for (const call of callsById.values()) {
      clearRingTimer(call);
    }
  }

  return {
    getActiveForConversation,
    inviteOrJoin,
    acceptOrJoin,
    reject,
    leave,
    leaveByConversation,
    handleUserDisconnect,
    assertParticipant,
    updateMediaState,
    getCallRecipients,
    stopAllTimers,
  };
}
