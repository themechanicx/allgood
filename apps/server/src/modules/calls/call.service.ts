import crypto from 'node:crypto';
import type {
  ActiveCallDTO,
  CallCalleeDTO,
  CallKind,
  CallMediaStateDTO,
  CallParticipantDTO,
  ConversationType,
} from '@chat/shared';
import type { StorageService } from '../../lib/storage.js';
import type { PresenceService, RealtimeEmitter } from '../../realtime/types.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { MessageService } from '../messages/message.service.js';
import { areUsersBlocked } from '../safety/blocks.js';
import { User } from '../users/user.model.js';

export const MAX_CALL_PARTICIPANTS = 4;
const RING_TIMEOUT_MS = 60_000;

interface InternalCall {
  callId: string;
  conversationId: string;
  conversationType: ConversationType;
  conversationName: string | null;
  kind: CallKind;
  initiatorId: string;
  initiatorName: string;
  participants: Map<string, CallParticipantDTO>;
  invitedIds: Set<string>;
  ringingTargets: Map<string, CallCalleeDTO>;
  everConnected: boolean;
  startedAt: Date;
  connectedAt: Date | null;
  ringTimer: ReturnType<typeof setTimeout> | null;
  finalized: boolean;
  isLounge?: boolean;
}

export interface CallServiceDeps {
  emitter: RealtimeEmitter;
  messageService: MessageService;
  presence?: PresenceService;
  storage?: StorageService;
  onCallInvite?: (call: ActiveCallDTO, recipientIds: string[]) => void | Promise<void>;
  onCallResolved?: (callId: string, userIds: string[]) => void;
  onCallEnded?: (
    call: ActiveCallDTO,
    reason: 'ended' | 'declined' | 'missed' | 'canceled',
    missedRecipientIds: string[],
  ) => void | Promise<void>;
}

export interface CallService {
  getActiveForConversation(conversationId: string): ActiveCallDTO | null;
  getPendingIncomingForUser(userId: string): ActiveCallDTO[];
  inviteOrJoin(
    actorId: string,
    conversationId: string,
    kind: CallKind,
    opts?: { lounge?: boolean },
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
  handleUserReconnect(userId: string): void;
  assertParticipant(callId: string, userId: string, peerUserId?: string): InternalCall | null;
  updateMediaState(
    userId: string,
    callId: string,
    mediaState: CallMediaStateDTO,
  ): { call: ActiveCallDTO; recipients: string[] } | null;
  getCallRecipients(callId: string, excludeUserId: string): string[];
  stopAllTimers(): void;
}

function toDTO(call: InternalCall, viewerUserId?: string): ActiveCallDTO {
  const conversationName =
    call.conversationType === 'direct' && viewerUserId && viewerUserId !== call.initiatorId
      ? call.initiatorName
      : call.conversationName;
  return {
    callId: call.callId,
    conversationId: call.conversationId,
    kind: call.kind,
    initiatorId: call.initiatorId,
    participants: Array.from(call.participants.values()),
    startedAt: call.startedAt.toISOString(),
    connectedAt: call.connectedAt ? call.connectedAt.toISOString() : null,
    maxParticipants: MAX_CALL_PARTICIPANTS,
    conversationType: call.conversationType,
    conversationName,
    ringingTargets: Array.from(call.ringingTargets.values()),
    ...(call.isLounge ? { isLounge: true } : {}),
  };
}

export function createCallService({
  emitter,
  messageService,
  presence,
  storage,
  onCallInvite,
  onCallResolved,
  onCallEnded,
}: CallServiceDeps): CallService {
  const callsById = new Map<string, InternalCall>();
  const callIdByConv = new Map<string, string>();
  const callIdsByUser = new Map<string, Set<string>>();
  const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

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
    reason: 'ended' | 'declined' | 'missed' | 'canceled',
    finalParticipantIds: string[],
  ): Promise<void> {
    if (call.finalized) return;
    call.finalized = true;
    clearRingTimer(call);
    const missedRecipientIds = Array.from(call.invitedIds);
    const finalParticipants = Array.from(call.participants.values());
    const finalDto: ActiveCallDTO = {
      ...toDTO(call, missedRecipientIds[0]),
      participants:
        finalParticipants.length > 0
          ? finalParticipants
          : [
              {
                userId: call.initiatorId,
                name: call.initiatorName,
                avatarUrl: null,
                mediaState: { audioEnabled: true, videoEnabled: call.kind === 'video', screenSharing: false },
              },
            ],
    };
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
    const status = call.everConnected
      ? 'completed'
      : reason === 'declined'
        ? 'declined'
        : reason === 'canceled'
          ? 'canceled'
          : 'missed';

    emitter.toConversation(call.conversationId, 'call:ended', {
      callId: call.callId,
      conversationId: call.conversationId,
      reason,
    });
    if (call.isLounge) {
      emitter.toConversation(call.conversationId, 'conversation:call-active', {
        conversationId: call.conversationId,
        call: null,
      });
    }

    onCallResolved?.(
      call.callId,
      Array.from(new Set([...missedRecipientIds, ...finalParticipantIds])),
    );

    if (
      onCallEnded &&
      !call.everConnected &&
      (reason === 'missed' || reason === 'canceled') &&
      missedRecipientIds.length > 0
    ) {
      Promise.resolve(onCallEnded(finalDto, reason, missedRecipientIds)).catch(() => undefined);
    }

    const label = call.kind === 'video' ? 'Video call' : 'Voice call';
    const text =
      status === 'completed'
        ? `${label} · ${Math.floor(durationSec / 60)}:${String(durationSec % 60).padStart(2, '0')}`
        : status === 'declined'
          ? `Declined ${label.toLowerCase()}`
          : status === 'canceled'
            ? `Canceled ${label.toLowerCase()}`
            : `Missed ${label.toLowerCase()}`;

    try {
      const convMeta = await Conversation.findById(call.conversationId, { isSecretChat: 1 }).lean();
      if (!convMeta?.isSecretChat) {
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

  function getPendingIncomingForUser(userId: string): ActiveCallDTO[] {
    const pending: ActiveCallDTO[] = [];
    for (const call of callsById.values()) {
      if (!call.finalized && call.invitedIds.has(userId)) {
        pending.push(toDTO(call, userId));
      }
    }
    return pending;
  }

  async function inviteOrJoin(
    actorId: string,
    conversationId: string,
    kind: CallKind,
    opts?: { lounge?: boolean },
  ): Promise<{ ok: true; call: ActiveCallDTO; joinedExisting: boolean } | { ok: false; error: string }> {
    const existingId = callIdByConv.get(conversationId);
    if (existingId) {
      const res = await acceptOrJoin(actorId, existingId);
      if (!res.ok) return res;
      return { ok: true, call: res.call, joinedExisting: true };
    }

    const conv = await Conversation.findById(conversationId, {
      type: 1,
      name: 1,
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

    const rawOtherIds = memberIds.filter((id) => id !== actorId);
    const otherUsers =
      rawOtherIds.length > 0
        ? await User.find(
            { _id: { $in: rawOtherIds } },
            { name: 1, avatarKey: 1, isBot: 1, isDemo: 1, contactUserIds: 1, 'privacy.silenceUnknownCallers': 1 },
          ).lean()
        : [];
    const humanUsers = otherUsers.filter((u) => !u.isBot);
    if (conv.type === 'direct' && humanUsers.length === 0) {
      return { ok: false, error: 'CANNOT_CALL_BOT' };
    }
    if (conv.type === 'direct' && humanUsers[0]) {
      if (await areUsersBlocked(actorId, humanUsers[0]._id.toString())) {
        return { ok: false, error: 'BLOCKED' };
      }
      if (
        !humanUsers[0].isDemo &&
        humanUsers[0].privacy?.silenceUnknownCallers &&
        !(humanUsers[0].contactUserIds ?? []).some((id) => id.toString() === actorId)
      ) {
        return { ok: false, error: 'This user silences calls from unknown callers' };
      }
    }

    const otherIds = humanUsers.map((u) => u._id.toString());
    const avatarKeys = humanUsers
      .map((u) => u.avatarKey)
      .filter((key): key is string => Boolean(key));

    const [participant, onlineMap, avatarUrlMap] = await Promise.all([
      loadParticipant(actorId, kind),
      presence && otherIds.length > 0
        ? presence.isOnline(otherIds)
        : Promise.resolve({} as Record<string, boolean>),
      storage && avatarKeys.length > 0
        ? storage.getDownloadUrls(avatarKeys)
        : Promise.resolve(new Map<string, string>()),
    ]);

    const ringingTargets = new Map<string, CallCalleeDTO>();
    for (const user of humanUsers) {
      const uid = user._id.toString();
      ringingTargets.set(uid, {
        userId: uid,
        name: user.name ?? 'User',
        avatarUrl: user.avatarKey ? (avatarUrlMap.get(user.avatarKey) ?? null) : null,
        online: Boolean(onlineMap[uid]),
      });
    }

    // Re-check synchronously after awaits so concurrent invites cannot orphan a call.
    const racedId = callIdByConv.get(conversationId);
    if (racedId) {
      const res = await acceptOrJoin(actorId, racedId);
      if (!res.ok) return res;
      return { ok: true, call: res.call, joinedExisting: true };
    }

    const callId = crypto.randomUUID();
    const isLounge = Boolean(opts?.lounge && conv.type === 'group');
    const call: InternalCall = {
      callId,
      conversationId,
      conversationType: conv.type,
      conversationName: conv.type === 'group' ? (conv.name ?? null) : (humanUsers[0]?.name ?? null),
      kind,
      initiatorId: actorId,
      initiatorName: participant.name,
      participants: new Map([[actorId, participant]]),
      invitedIds: isLounge ? new Set() : new Set(otherIds),
      ringingTargets,
      everConnected: isLounge,
      startedAt: new Date(),
      connectedAt: isLounge ? new Date() : null,
      ringTimer: null,
      finalized: false,
      isLounge,
    };

    if (!isLounge) {
      call.ringTimer = setTimeout(() => {
        if (!call.finalized && !call.everConnected) {
          void finalizeCall(call, 'missed', Array.from(call.participants.keys()));
        }
      }, RING_TIMEOUT_MS);
      call.ringTimer.unref?.();
    }

    callsById.set(callId, call);
    callIdByConv.set(conversationId, callId);
    trackUser(actorId, callId);

    const callerDto = toDTO(call, actorId);
    if (isLounge) {
      emitter.toConversation(conversationId, 'conversation:call-active', {
        conversationId,
        call: callerDto,
      });
    } else {
      for (const recipientId of otherIds) {
        emitter.toUser(recipientId, 'call:incoming', toDTO(call, recipientId));
      }
      if (onCallInvite && otherIds.length > 0) {
        Promise.resolve(onCallInvite(toDTO(call, otherIds[0]), otherIds)).catch(() => undefined);
      }
    }

    return { ok: true, call: callerDto, joinedExisting: false };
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
    if (call.conversationType === 'direct') {
      const peerId = call.initiatorId !== actorId ? call.initiatorId : Array.from(call.participants.keys()).find((id) => id !== actorId);
      if (peerId && (await areUsersBlocked(actorId, peerId))) {
        return { ok: false, error: 'BLOCKED' };
      }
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
    call.ringingTargets.delete(actorId);
    trackUser(actorId, call.callId);
    onCallResolved?.(call.callId, [actorId]);
    emitter.toUser(actorId, 'call:dismiss', {
      callId: call.callId,
      conversationId: call.conversationId,
      reason: 'answered',
    });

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
    call.ringingTargets.delete(actorId);
    onCallResolved?.(call.callId, [actorId]);
    emitter.toUser(actorId, 'call:dismiss', {
      callId: call.callId,
      conversationId: call.conversationId,
      reason: 'declined',
    });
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
      const reason = call.everConnected
        ? 'ended'
        : actorId === call.initiatorId
          ? 'canceled'
          : 'missed';
      await finalizeCall(call, reason, allIds);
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
    if (disconnectTimers.has(userId)) return;
    // Give mobile devices 15s to recover from Wi-Fi/5G handoffs or brief backgrounding before dropping the call.
    const timer = setTimeout(() => {
      disconnectTimers.delete(userId);
      const current = callIdsByUser.get(userId);
      if (!current || current.size === 0) return;
      for (const callId of Array.from(current)) {
        void leave(userId, callId);
      }
    }, 15_000);
    timer.unref?.();
    disconnectTimers.set(userId, timer);
  }

  function handleUserReconnect(userId: string): void {
    const timer = disconnectTimers.get(userId);
    if (timer) {
      clearTimeout(timer);
      disconnectTimers.delete(userId);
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
    for (const timer of disconnectTimers.values()) {
      clearTimeout(timer);
    }
    disconnectTimers.clear();
  }

  return {
    getActiveForConversation,
    getPendingIncomingForUser,
    inviteOrJoin,
    acceptOrJoin,
    reject,
    leave,
    leaveByConversation,
    handleUserDisconnect,
    handleUserReconnect,
    assertParticipant,
    updateMediaState,
    getCallRecipients,
    stopAllTimers,
  };
}
