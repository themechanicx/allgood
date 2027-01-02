import crypto from 'node:crypto';
import type {
  ActiveCallDTO,
  CallCalleeDTO,
  CallKind,
  CallMediaStateDTO,
  CallParticipantDTO,
  ConversationType,
} from '@chat/shared';
import type { Redis } from 'ioredis';
import { withRedisLock } from '../../lib/resilience.js';
import type { StorageService } from '../../lib/storage.js';
import type { PresenceService, RealtimeEmitter } from '../../realtime/types.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { MessageService } from '../messages/message.service.js';
import { areUsersBlocked } from '../safety/blocks.js';
import { User } from '../users/user.model.js';

export const MAX_CALL_PARTICIPANTS = 4;
const RING_TIMEOUT_MS = 60_000;
const CALL_TTL_SECONDS = 4 * 60 * 60; // 4h hard safety cap for orphaned calls
const PENDING_TTL_SECONDS = 120;
const FINALIZE_GUARD_TTL_SECONDS = 120;
const DISCONNECT_GRACE_MS = 15_000;
const DISCONNECT_KEY_TTL_SECONDS = 30;
const RING_SWEEP_INTERVAL_MS = 5_000;

const REDIS_CALL_DATA_PREFIX = 'call:data:';
const REDIS_CALL_CONV_PREFIX = 'call:conv:';
const REDIS_CALL_USER_PREFIX = 'call:user:';
const REDIS_CALL_PENDING_PREFIX = 'call:pending:';
const REDIS_CALL_LOCK_PREFIX = 'call:lock:';
const REDIS_CALL_FINALIZE_PREFIX = 'call:finalize:';
const REDIS_CALL_DISCONNECT_PREFIX = 'call:disconnect:';
const REDIS_CALL_RING_DEADLINES = 'call:ring_deadlines';

const CLEAR_CONV_CALL_IF_MATCH_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const CLAIM_CONV_AND_DATA_LUA = `
if redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3], 'NX') then
  redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
  return 1
end
return 0
`;

interface PersistedCall {
  callId: string;
  conversationId: string;
  conversationType: ConversationType;
  conversationName: string | null;
  kind: CallKind;
  initiatorId: string;
  initiatorName: string;
  participants: Record<string, CallParticipantDTO>;
  invitedIds: string[];
  ringingTargets: Record<string, CallCalleeDTO>;
  everConnected: boolean;
  startedAt: string;
  connectedAt: string | null;
  finalized: boolean;
  isLounge?: boolean;
}

export interface CallServiceDeps {
  redis?: Redis;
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
  getActiveForConversation(conversationId: string): Promise<ActiveCallDTO | null>;
  getPendingIncomingForUser(userId: string): Promise<ActiveCallDTO[]>;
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
  handleUserReconnect(userId: string): Promise<void>;
  assertParticipant(callId: string, userId: string, peerUserId?: string): Promise<boolean>;
  updateMediaState(
    userId: string,
    callId: string,
    mediaState: CallMediaStateDTO,
  ): Promise<{ call: ActiveCallDTO; recipients: string[] } | null>;
  getCallRecipients(callId: string, excludeUserId: string): Promise<string[]>;
  sweepExpiredRings(): Promise<number>;
  stopAllTimers(): void;
}

function toDTO(call: PersistedCall, viewerUserId?: string): ActiveCallDTO {
  const conversationName =
    call.conversationType === 'direct' && viewerUserId && viewerUserId !== call.initiatorId
      ? call.initiatorName
      : call.conversationName;
  return {
    callId: call.callId,
    conversationId: call.conversationId,
    kind: call.kind,
    initiatorId: call.initiatorId,
    participants: Object.values(call.participants),
    startedAt: call.startedAt,
    connectedAt: call.connectedAt,
    maxParticipants: MAX_CALL_PARTICIPANTS,
    conversationType: call.conversationType,
    conversationName,
    ringingTargets: Object.values(call.ringingTargets),
    ...(call.isLounge ? { isLounge: true } : {}),
  };
}

export function createCallService({
  redis,
  emitter,
  messageService,
  presence,
  storage,
  onCallInvite,
  onCallResolved,
  onCallEnded,
}: CallServiceDeps): CallService {
  // Local fallback maps used ONLY when `redis` is omitted (standalone unit tests).
  const memCallsById = new Map<string, PersistedCall>();
  const memCallIdByConv = new Map<string, string>();
  const memCallIdsByUser = new Map<string, Set<string>>();
  const memPendingByUser = new Map<string, Set<string>>();
  const memRingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let ringSweepTimer: ReturnType<typeof setInterval> | null = null;

  async function readCall(callId: string): Promise<PersistedCall | null> {
    if (!redis) {
      return memCallsById.get(callId) ?? null;
    }
    const raw = await redis.get(`${REDIS_CALL_DATA_PREFIX}${callId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PersistedCall;
    } catch {
      return null;
    }
  }

  async function saveCall(call: PersistedCall): Promise<void> {
    if (!redis) {
      memCallsById.set(call.callId, call);
      return;
    }
    await redis.set(
      `${REDIS_CALL_DATA_PREFIX}${call.callId}`,
      JSON.stringify(call),
      'EX',
      CALL_TTL_SECONDS,
    );
  }

  function assertPipelineOk(
    results: Array<[Error | null, unknown]> | null,
    op: string,
  ): void {
    if (!results) {
      throw new Error(`Redis pipeline returned null during ${op}`);
    }
    for (const [err] of results) {
      if (err) {
        throw err;
      }
    }
  }

  async function clearConvCallPointerIfMatch(
    conversationId: string,
    expectedCallId: string,
  ): Promise<void> {
    if (!redis) {
      if (memCallIdByConv.get(conversationId) === expectedCallId) {
        memCallIdByConv.delete(conversationId);
      }
      return;
    }
    const convKey = `${REDIS_CALL_CONV_PREFIX}${conversationId}`;
    if (typeof redis.eval === 'function') {
      await redis.eval(CLEAR_CONV_CALL_IF_MATCH_LUA, 1, convKey, expectedCallId);
      return;
    }
    const cur = await redis.get(convKey);
    if (cur === expectedCallId) {
      await redis.del(convKey);
    }
  }

  async function claimConvAndWriteCall(call: PersistedCall): Promise<boolean> {
    if (!redis) {
      if (memCallIdByConv.has(call.conversationId)) return false;
      memCallIdByConv.set(call.conversationId, call.callId);
      memCallsById.set(call.callId, call);
      return true;
    }
    const convKey = `${REDIS_CALL_CONV_PREFIX}${call.conversationId}`;
    const dataKey = `${REDIS_CALL_DATA_PREFIX}${call.callId}`;
    const payload = JSON.stringify(call);
    if (typeof redis.eval === 'function') {
      const res = await redis.eval(
        CLAIM_CONV_AND_DATA_LUA,
        2,
        convKey,
        dataKey,
        call.callId,
        payload,
        String(CALL_TTL_SECONDS),
      );
      return Number(res) === 1;
    }
    await saveCall(call);
    const claimed = await claimConvCallId(call.conversationId, call.callId);
    if (!claimed) {
      await redis.del(dataKey).catch(() => undefined);
    }
    return claimed;
  }

  async function deleteCallRecord(call: PersistedCall): Promise<void> {
    clearLocalRingTimer(call.callId);
    if (!redis) {
      memCallsById.delete(call.callId);
      await clearConvCallPointerIfMatch(call.conversationId, call.callId);
      for (const uid of Object.keys(call.participants)) {
        const s = memCallIdsByUser.get(uid);
        if (s) {
          s.delete(call.callId);
          if (s.size === 0) memCallIdsByUser.delete(uid);
        }
      }
      for (const uid of call.invitedIds) {
        const p = memPendingByUser.get(uid);
        if (p) {
          p.delete(call.callId);
          if (p.size === 0) memPendingByUser.delete(uid);
        }
      }
      return;
    }

    const pipe = redis.pipeline();
    pipe.del(`${REDIS_CALL_DATA_PREFIX}${call.callId}`);
    pipe.zrem(REDIS_CALL_RING_DEADLINES, call.callId);
    for (const uid of Object.keys(call.participants)) {
      pipe.srem(`${REDIS_CALL_USER_PREFIX}${uid}`, call.callId);
    }
    for (const uid of call.invitedIds) {
      pipe.srem(`${REDIS_CALL_PENDING_PREFIX}${uid}`, call.callId);
    }

    const [convRes, pipeRes] = await Promise.allSettled([
      clearConvCallPointerIfMatch(call.conversationId, call.callId),
      pipe.exec(),
    ]);

    const pipeFailed =
      pipeRes.status === 'rejected' ||
      !pipeRes.value ||
      pipeRes.value.some(([err]) => Boolean(err));
    if (pipeFailed) {
      await Promise.allSettled([
        redis.del(`${REDIS_CALL_DATA_PREFIX}${call.callId}`).catch(() => undefined),
        redis.zrem(REDIS_CALL_RING_DEADLINES, call.callId).catch(() => undefined),
      ]);
    }
    if (convRes.status === 'rejected') {
      await clearConvCallPointerIfMatch(call.conversationId, call.callId).catch(() => undefined);
    }
  }

  async function persistNewCallState(
    call: PersistedCall,
    actorId: string,
    otherIds: string[],
    startedAtMs: number,
  ): Promise<void> {
    if (!redis) {
      memCallsById.set(call.callId, call);
      await trackUser(actorId, call.callId);
      if (!call.isLounge) {
        await addPendingInvite(otherIds, call.callId);
        await scheduleRingTimeout(call.callId, startedAtMs);
      }
      return;
    }

    // call:data:<callId> is already written atomically with call:conv by claimConvAndWriteCall.
    const pipe = redis.pipeline();
    const userKey = `${REDIS_CALL_USER_PREFIX}${actorId}`;
    pipe.sadd(userKey, call.callId);
    pipe.expire(userKey, CALL_TTL_SECONDS);

    if (!call.isLounge) {
      for (const uid of otherIds) {
        const pendingKey = `${REDIS_CALL_PENDING_PREFIX}${uid}`;
        pipe.sadd(pendingKey, call.callId);
        pipe.expire(pendingKey, PENDING_TTL_SECONDS);
      }
      pipe.zadd(REDIS_CALL_RING_DEADLINES, startedAtMs + RING_TIMEOUT_MS, call.callId);
    }

    try {
      assertPipelineOk(await pipe.exec(), 'persistNewCallState');
    } catch (err) {
      await deleteCallRecord(call).catch(() => undefined);
      throw err;
    }

    if (!call.isLounge) {
      // Attach local timer as a fast path; Redis finalize guard guarantees exact-once execution.
      clearLocalRingTimer(call.callId);
      const timer = setTimeout(() => {
        memRingTimers.delete(call.callId);
        void expireRingingCallIfUnconnected(call.callId);
      }, RING_TIMEOUT_MS);
      timer.unref?.();
      memRingTimers.set(call.callId, timer);
    }
  }

  async function persistAcceptedCallState(
    call: PersistedCall,
    previousCallJson: string,
    actorId: string,
    clearedRingTimeout: boolean,
  ): Promise<void> {
    if (!redis) {
      if (clearedRingTimeout) {
        clearLocalRingTimer(call.callId);
      }
      memCallsById.set(call.callId, call);
      await trackUser(actorId, call.callId);
      await removePendingInvite(actorId, call.callId);
      return;
    }

    const dataKey = `${REDIS_CALL_DATA_PREFIX}${call.callId}`;
    const pipe = redis.pipeline();
    if (clearedRingTimeout) {
      pipe.zrem(REDIS_CALL_RING_DEADLINES, call.callId);
    }
    pipe.set(dataKey, JSON.stringify(call), 'EX', CALL_TTL_SECONDS);
    const userKey = `${REDIS_CALL_USER_PREFIX}${actorId}`;
    pipe.sadd(userKey, call.callId);
    pipe.expire(userKey, CALL_TTL_SECONDS);
    pipe.srem(`${REDIS_CALL_PENDING_PREFIX}${actorId}`, call.callId);
    try {
      assertPipelineOk(await pipe.exec(), 'persistAcceptedCallState');
    } catch (err) {
      // Best-effort rollback so a partial pipeline failure (where SET call:data committed
      // before a later command failed) cannot suppress call:participant-joined on retry.
      await redis.set(dataKey, previousCallJson, 'EX', CALL_TTL_SECONDS).catch(() => undefined);
      throw err;
    }

    if (clearedRingTimeout) {
      clearLocalRingTimer(call.callId);
    }
  }

  async function getConvCallId(conversationId: string): Promise<string | null> {
    if (!redis) return memCallIdByConv.get(conversationId) ?? null;
    return redis.get(`${REDIS_CALL_CONV_PREFIX}${conversationId}`);
  }

  async function claimConvCallId(conversationId: string, callId: string): Promise<boolean> {
    if (!redis) {
      if (memCallIdByConv.has(conversationId)) return false;
      memCallIdByConv.set(conversationId, callId);
      return true;
    }
    const res = await redis.set(
      `${REDIS_CALL_CONV_PREFIX}${conversationId}`,
      callId,
      'EX',
      CALL_TTL_SECONDS,
      'NX',
    );
    return res === 'OK';
  }

  async function trackUser(userId: string, callId: string): Promise<void> {
    if (!redis) {
      let set = memCallIdsByUser.get(userId);
      if (!set) {
        set = new Set();
        memCallIdsByUser.set(userId, set);
      }
      set.add(callId);
      return;
    }
    const key = `${REDIS_CALL_USER_PREFIX}${userId}`;
    await redis.pipeline().sadd(key, callId).expire(key, CALL_TTL_SECONDS).exec();
  }

  async function untrackUser(userId: string, callId: string): Promise<void> {
    if (!redis) {
      const set = memCallIdsByUser.get(userId);
      if (!set) return;
      set.delete(callId);
      if (set.size === 0) memCallIdsByUser.delete(userId);
      return;
    }
    await redis.srem(`${REDIS_CALL_USER_PREFIX}${userId}`, callId);
  }

  async function getUserCallIds(userId: string): Promise<string[]> {
    if (!redis) {
      return Array.from(memCallIdsByUser.get(userId) ?? []);
    }
    return redis.smembers(`${REDIS_CALL_USER_PREFIX}${userId}`);
  }

  async function addPendingInvite(userIds: string[], callId: string): Promise<void> {
    if (userIds.length === 0) return;
    if (!redis) {
      for (const uid of userIds) {
        let set = memPendingByUser.get(uid);
        if (!set) {
          set = new Set();
          memPendingByUser.set(uid, set);
        }
        set.add(callId);
      }
      return;
    }
    const pipe = redis.pipeline();
    for (const uid of userIds) {
      const key = `${REDIS_CALL_PENDING_PREFIX}${uid}`;
      pipe.sadd(key, callId);
      pipe.expire(key, PENDING_TTL_SECONDS);
    }
    await pipe.exec();
  }

  async function removePendingInvite(userId: string, callId: string): Promise<void> {
    if (!redis) {
      const set = memPendingByUser.get(userId);
      if (!set) return;
      set.delete(callId);
      if (set.size === 0) memPendingByUser.delete(userId);
      return;
    }
    await redis.srem(`${REDIS_CALL_PENDING_PREFIX}${userId}`, callId);
  }

  function clearLocalRingTimer(callId: string): void {
    const timer = memRingTimers.get(callId);
    if (timer) {
      clearTimeout(timer);
      memRingTimers.delete(callId);
    }
  }

  async function scheduleRingTimeout(callId: string, startedAtMs: number): Promise<void> {
    const deadlineMs = startedAtMs + RING_TIMEOUT_MS;
    if (redis) {
      await redis.zadd(REDIS_CALL_RING_DEADLINES, deadlineMs, callId);
    }
    // Also attach a local timer as a fast path; the Redis finalize guard ensures exact-once execution.
    clearLocalRingTimer(callId);
    const timer = setTimeout(() => {
      memRingTimers.delete(callId);
      void expireRingingCallIfUnconnected(callId);
    }, RING_TIMEOUT_MS);
    timer.unref?.();
    memRingTimers.set(callId, timer);
  }

  async function clearRingTimeout(callId: string): Promise<void> {
    clearLocalRingTimer(callId);
    if (redis) {
      await redis.zrem(REDIS_CALL_RING_DEADLINES, callId);
    }
  }

  async function claimFinalizeOnce(callId: string): Promise<boolean> {
    if (!redis) return true;
    const res = await redis.set(
      `${REDIS_CALL_FINALIZE_PREFIX}${callId}`,
      '1',
      'EX',
      FINALIZE_GUARD_TTL_SECONDS,
      'NX',
    );
    return res === 'OK';
  }

  async function withCallLock<T>(callId: string, fn: () => Promise<T>): Promise<T> {
    return withRedisLock(redis, `${REDIS_CALL_LOCK_PREFIX}${callId}`, 5_000, fn);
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
    call: PersistedCall,
    reason: 'ended' | 'declined' | 'missed' | 'canceled',
    finalParticipantIds: string[],
  ): Promise<void> {
    if (call.finalized) return;
    if (!(await claimFinalizeOnce(call.callId))) return;
    call.finalized = true;
    clearLocalRingTimer(call.callId);

    const missedRecipientIds = [...call.invitedIds];
    const finalParticipants = Object.values(call.participants);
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
                mediaState: {
                  audioEnabled: true,
                  videoEnabled: call.kind === 'video',
                  screenSharing: false,
                },
              },
            ],
    };

    await deleteCallRecord(call);

    const notifyIds = new Set<string>([
      ...Object.keys(call.participants),
      ...call.invitedIds,
      ...finalParticipantIds,
    ]);
    for (const uid of notifyIds) {
      emitter.toUser(uid, 'call:ended', {
        callId: call.callId,
        conversationId: call.conversationId,
        reason,
      });
    }
    if (call.isLounge) {
      emitter.toConversation(call.conversationId, 'conversation:call-active', {
        conversationId: call.conversationId,
        call: null,
      });
    }

    onCallResolved?.(call.callId, Array.from(notifyIds));

    if (onCallEnded && (reason === 'missed' || reason === 'canceled') && missedRecipientIds.length > 0) {
      Promise.resolve(onCallEnded(finalDto, reason, missedRecipientIds)).catch(() => undefined);
    }

    if (call.isLounge) return;

    const durationSec = call.connectedAt
      ? Math.max(1, Math.round((Date.now() - Date.parse(call.connectedAt)) / 1000))
      : 0;
    const status = call.everConnected ? 'completed' : reason === 'ended' ? 'missed' : reason;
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

  async function expireRingingCallIfUnconnected(callId: string): Promise<boolean> {
    try {
      return await withCallLock(callId, async () => {
        const call = await readCall(callId);
        if (!call || call.finalized || call.everConnected) {
          await clearRingTimeout(callId);
          return false;
        }
        await finalizeCall(call, 'missed', Object.keys(call.participants));
        return true;
      });
    } catch {
      return false;
    }
  }

  async function sweepExpiredRings(): Promise<number> {
    if (!redis) return 0;
    let expired = 0;
    try {
      const dueCallIds = await redis.zrangebyscore(
        REDIS_CALL_RING_DEADLINES,
        '-inf',
        Date.now(),
        'LIMIT',
        0,
        25,
      );
      for (const callId of dueCallIds) {
        const didExpire = await expireRingingCallIfUnconnected(callId);
        if (didExpire) expired += 1;
      }
    } catch {
      // Ignore transient Redis errors; next sweep tick retries.
    }
    return expired;
  }

  if (redis) {
    ringSweepTimer = setInterval(() => {
      void sweepExpiredRings();
    }, RING_SWEEP_INTERVAL_MS);
    ringSweepTimer.unref?.();
  }

  async function getActiveForConversation(conversationId: string): Promise<ActiveCallDTO | null> {
    const callId = await getConvCallId(conversationId);
    if (!callId) return null;
    const call = await readCall(callId);
    return call && !call.finalized ? toDTO(call) : null;
  }

  async function getPendingIncomingForUser(userId: string): Promise<ActiveCallDTO[]> {
    const callIds = redis
      ? await redis.smembers(`${REDIS_CALL_PENDING_PREFIX}${userId}`)
      : Array.from(memPendingByUser.get(userId) ?? []);
    if (callIds.length === 0) return [];

    const pending: ActiveCallDTO[] = [];
    for (const callId of callIds) {
      const call = await readCall(callId);
      if (call && !call.finalized && call.invitedIds.includes(userId)) {
        pending.push(toDTO(call, userId));
      } else {
        await removePendingInvite(userId, callId);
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
    const existingId = await getConvCallId(conversationId);
    if (existingId) {
      const res = await acceptOrJoin(actorId, existingId);
      if (res.ok) {
        return { ok: true, call: res.call, joinedExisting: true };
      }
      if (res.error !== 'CALL_ENDED') {
        return res;
      }
      // Stale conv pointer whose call already expired/ended: clear atomically if it still matches.
      await clearConvCallPointerIfMatch(conversationId, existingId);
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

    // Fetch actor and peer users in a single MongoDB round trip (eliminates separate loadParticipant lookup).
    const allMemberUsers = await User.find(
      { _id: { $in: memberIds } },
      { name: 1, avatarKey: 1, isBot: 1, isDemo: 1, contactUserIds: 1, 'privacy.silenceUnknownCallers': 1 },
    ).lean();
    const actorUser = allMemberUsers.find((u) => u._id.toString() === actorId);
    const humanUsers = allMemberUsers.filter((u) => u._id.toString() !== actorId && !u.isBot);

    if (conv.type === 'direct' && humanUsers.length === 0) {
      return { ok: false, error: 'CANNOT_CALL_BOT' };
    }
    if (
      conv.type === 'direct' &&
      humanUsers[0] &&
      !humanUsers[0].isDemo &&
      humanUsers[0].privacy?.silenceUnknownCallers &&
      !(humanUsers[0].contactUserIds ?? []).some((id) => id.toString() === actorId)
    ) {
      return { ok: false, error: 'This user silences calls from unknown callers' };
    }

    const otherIds = humanUsers.map((u) => u._id.toString());
    const avatarKeys = Array.from(
      new Set(
        [actorUser?.avatarKey, ...humanUsers.map((u) => u.avatarKey)].filter(
          (key): key is string => Boolean(key),
        ),
      ),
    );
    const directPeerId = conv.type === 'direct' && humanUsers[0] ? humanUsers[0]._id.toString() : null;

    const [blocked, onlineMap, avatarUrlMap] = await Promise.all([
      directPeerId ? areUsersBlocked(actorId, directPeerId) : Promise.resolve(false),
      presence && otherIds.length > 0
        ? presence.isOnline(otherIds)
        : Promise.resolve({} as Record<string, boolean>),
      storage && avatarKeys.length > 0
        ? storage.getDownloadUrls(avatarKeys)
        : Promise.resolve(new Map<string, string>()),
    ]);

    if (blocked) {
      return { ok: false, error: 'BLOCKED' };
    }

    const participant: CallParticipantDTO = {
      userId: actorId,
      name: actorUser?.name ?? 'User',
      avatarUrl: actorUser?.avatarKey ? (avatarUrlMap.get(actorUser.avatarKey) ?? null) : null,
      mediaState: {
        audioEnabled: true,
        videoEnabled: kind === 'video',
        screenSharing: false,
      },
    };

    const ringingTargets: Record<string, CallCalleeDTO> = {};
    for (const user of humanUsers) {
      const uid = user._id.toString();
      ringingTargets[uid] = {
        userId: uid,
        name: user.name ?? 'User',
        avatarUrl: user.avatarKey ? (avatarUrlMap.get(user.avatarKey) ?? null) : null,
        online: Boolean(onlineMap[uid]),
      };
    }

    const callId = crypto.randomUUID();
    const isLounge = Boolean(opts?.lounge && conv.type === 'group');
    const now = new Date();
    const call: PersistedCall = {
      callId,
      conversationId,
      conversationType: conv.type,
      conversationName: conv.type === 'group' ? (conv.name ?? null) : (humanUsers[0]?.name ?? null),
      kind,
      initiatorId: actorId,
      initiatorName: participant.name,
      participants: { [actorId]: participant },
      invitedIds: isLounge ? [] : [...otherIds],
      ringingTargets,
      everConnected: isLounge,
      startedAt: now.toISOString(),
      connectedAt: isLounge ? now.toISOString() : null,
      finalized: false,
      isLounge,
    };

    let claimed = await claimConvAndWriteCall(call);
    if (!claimed) {
      const racedId = await getConvCallId(conversationId);
      if (racedId) {
        const res = await acceptOrJoin(actorId, racedId);
        if (!res.ok) return res;
        return { ok: true, call: res.call, joinedExisting: true };
      }
      // Competing call ended between claim and read; retry claim once before failing safely.
      claimed = await claimConvAndWriteCall(call);
      if (!claimed) {
        const racedId2 = await getConvCallId(conversationId);
        if (racedId2) {
          const res = await acceptOrJoin(actorId, racedId2);
          if (!res.ok) return res;
          return { ok: true, call: res.call, joinedExisting: true };
        }
        return { ok: false, error: 'CALL_BUSY' };
      }
    }

    await persistNewCallState(call, actorId, otherIds, now.getTime());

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
    const initial = await readCall(callId);
    if (!initial || initial.finalized) {
      return { ok: false, error: 'CALL_ENDED' };
    }

    const peerId =
      initial.conversationType === 'direct'
        ? initial.initiatorId !== actorId
          ? initial.initiatorId
          : Object.keys(initial.participants).find((id) => id !== actorId)
        : undefined;

    const [allowed, blocked, participant] = await Promise.all([
      isActiveMember(initial.conversationId, actorId),
      peerId ? areUsersBlocked(actorId, peerId) : Promise.resolve(false),
      loadParticipant(actorId, initial.kind),
    ]);
    if (!allowed) {
      return { ok: false, error: 'FORBIDDEN' };
    }
    if (blocked) {
      return { ok: false, error: 'BLOCKED' };
    }

    return withCallLock(callId, async () => {
      const call = await readCall(callId);
      if (!call || call.finalized) {
        return { ok: false, error: 'CALL_ENDED' } as const;
      }

      const existing = call.participants[actorId];
      if (existing) {
        return { ok: true, call: toDTO(call), participant: existing, newlyJoined: false } as const;
      }

      const participantCount = Object.keys(call.participants).length;
      if (participantCount >= MAX_CALL_PARTICIPANTS) {
        emitter.toUser(actorId, 'call:full', {
          callId: call.callId,
          conversationId: call.conversationId,
        });
        return { ok: false, error: 'CALL_FULL' } as const;
      }

      const previousCallJson = JSON.stringify(call);
      call.participants[actorId] = participant;
      call.invitedIds = call.invitedIds.filter((id) => id !== actorId);
      delete call.ringingTargets[actorId];

      const nextCount = Object.keys(call.participants).length;
      let clearedRingTimeout = false;
      if (nextCount >= 2 && !call.everConnected) {
        call.everConnected = true;
        call.connectedAt = new Date().toISOString();
        clearedRingTimeout = true;
      }

      await persistAcceptedCallState(call, previousCallJson, actorId, clearedRingTimeout);

      onCallResolved?.(call.callId, [actorId]);
      emitter.toUser(actorId, 'call:dismiss', {
        callId: call.callId,
        conversationId: call.conversationId,
        reason: 'answered',
      });

      const dto = toDTO(call);
      for (const peerId of Object.keys(call.participants)) {
        if (peerId !== actorId) {
          emitter.toUser(peerId, 'call:participant-joined', {
            callId: call.callId,
            conversationId: call.conversationId,
            participant,
            participants: dto.participants,
          });
        }
      }

      return { ok: true, call: dto, participant, newlyJoined: true } as const;
    });
  }

  async function reject(actorId: string, callId: string): Promise<void> {
    await withCallLock(callId, async () => {
      const call = await readCall(callId);
      if (!call || call.finalized) return;
      if (!call.invitedIds.includes(actorId)) return;

      call.invitedIds = call.invitedIds.filter((id) => id !== actorId);
      delete call.ringingTargets[actorId];
      await removePendingInvite(actorId, call.callId);

      onCallResolved?.(call.callId, [actorId]);
      emitter.toUser(actorId, 'call:dismiss', {
        callId: call.callId,
        conversationId: call.conversationId,
        reason: 'declined',
      });

      if (!call.everConnected && call.invitedIds.length === 0) {
        await finalizeCall(call, 'declined', [call.initiatorId, actorId]);
      } else {
        await saveCall(call);
      }
    });
  }

  async function leave(actorId: string, callId: string): Promise<void> {
    await withCallLock(callId, async () => {
      const call = await readCall(callId);
      if (!call || call.finalized) return;
      if (!call.participants[actorId]) return;

      const allIds = Object.keys(call.participants);
      delete call.participants[actorId];
      await untrackUser(actorId, call.callId);

      const remainingIds = Object.keys(call.participants);
      for (const peerId of remainingIds) {
        emitter.toUser(peerId, 'call:participant-left', {
          callId: call.callId,
          conversationId: call.conversationId,
          userId: actorId,
        });
      }

      if (remainingIds.length === 0 || (call.everConnected && remainingIds.length <= 1)) {
        const reason = call.everConnected
          ? 'ended'
          : actorId === call.initiatorId
            ? 'canceled'
            : 'missed';
        await finalizeCall(call, reason, allIds);
      } else {
        await saveCall(call);
      }
    });
  }

  async function leaveByConversation(conversationId: string, userId: string): Promise<void> {
    const callId = await getConvCallId(conversationId);
    if (!callId) return;
    await leave(userId, callId);
  }

  async function handleUserDisconnect(userId: string): Promise<void> {
    const activeIds = await getUserCallIds(userId);
    if (activeIds.length === 0) return;

    const disconnectToken = crypto.randomUUID();
    if (redis) {
      await redis.set(
        `${REDIS_CALL_DISCONNECT_PREFIX}${userId}`,
        disconnectToken,
        'EX',
        DISCONNECT_KEY_TTL_SECONDS,
      );
    }

    if (disconnectTimers.has(userId)) return;
    // Give mobile devices 15s to recover from Wi-Fi/5G handoffs or reconnect to another replica before dropping.
    const timer = setTimeout(() => {
      disconnectTimers.delete(userId);
      void (async () => {
        if (redis) {
          const currentToken = await redis.get(`${REDIS_CALL_DISCONNECT_PREFIX}${userId}`);
          if (!currentToken) {
            // Reconnected on this or another replica during the grace window.
            return;
          }
          if (presence) {
            const online = await presence.isOnline([userId]).catch(() => ({} as Record<string, boolean>));
            if (online[userId]) {
              await redis.del(`${REDIS_CALL_DISCONNECT_PREFIX}${userId}`).catch(() => undefined);
              return;
            }
          }
          await redis.del(`${REDIS_CALL_DISCONNECT_PREFIX}${userId}`).catch(() => undefined);
        }
        const current = await getUserCallIds(userId);
        for (const callId of current) {
          await leave(userId, callId);
        }
      })();
    }, DISCONNECT_GRACE_MS);
    timer.unref?.();
    disconnectTimers.set(userId, timer);
  }

  async function handleUserReconnect(userId: string): Promise<void> {
    const timer = disconnectTimers.get(userId);
    if (timer) {
      clearTimeout(timer);
      disconnectTimers.delete(userId);
    }
    if (redis) {
      await redis.del(`${REDIS_CALL_DISCONNECT_PREFIX}${userId}`).catch(() => undefined);
    }
  }

  async function assertParticipant(
    callId: string,
    userId: string,
    peerUserId?: string,
  ): Promise<boolean> {
    const call = await readCall(callId);
    if (!call || call.finalized) return false;
    if (!call.participants[userId]) return false;
    if (peerUserId && !call.participants[peerUserId]) return false;
    return true;
  }

  async function updateMediaState(
    userId: string,
    callId: string,
    mediaState: CallMediaStateDTO,
  ): Promise<{ call: ActiveCallDTO; recipients: string[] } | null> {
    return withCallLock(callId, async () => {
      const call = await readCall(callId);
      if (!call || call.finalized) return null;
      const participant = call.participants[userId];
      if (!participant) return null;
      participant.mediaState = mediaState;
      await saveCall(call);
      const recipients = Object.keys(call.participants).filter((id) => id !== userId);
      return { call: toDTO(call), recipients };
    });
  }

  async function getCallRecipients(callId: string, excludeUserId: string): Promise<string[]> {
    const call = await readCall(callId);
    if (!call || call.finalized || !call.participants[excludeUserId]) return [];
    return Object.keys(call.participants).filter((id) => id !== excludeUserId);
  }

  function stopAllTimers(): void {
    if (ringSweepTimer) {
      clearInterval(ringSweepTimer);
      ringSweepTimer = null;
    }
    for (const timer of memRingTimers.values()) {
      clearTimeout(timer);
    }
    memRingTimers.clear();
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
    sweepExpiredRings,
    stopAllTimers,
  };
}
