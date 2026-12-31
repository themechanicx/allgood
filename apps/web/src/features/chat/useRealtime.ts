'use client';

import { useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type {
  ActiveCallDTO,
  CallCollabInput,
  CallIceInput,
  CallMediaStateDTO,
  CallParticipantDTO,
  CallSdpInput,
  ConversationDTO,
  MessageDTO,
  MessageReminderDTO,
  PublicUser,
  ScamAlertEventDTO,
} from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useCallStore } from '@/features/calls/useCallStore';
import { playMessageNotificationTone, stopAllRingtones } from '@/features/calls/ringtone';
import { callManager } from '@/features/calls/webrtc';
import { apiFetch } from '@/lib/api';
import {
  listOutbox,
  removeOutbox,
} from '@/lib/offlineDb';
import { disconnectSocket, getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import {
  applyDeliveredToConversations,
  applyNewMessageToConversations,
  applyPresenceToConversations,
  applyReadToConversations,
  applyUserUpdatedToConversations,
  flattenMessages,
  getLatestConfirmedMessageId,
  markMessagesDeliveredInPages,
  mergeAfterMessagesInPages,
  removeConversationFromList,
  removeMessageFromPages,
  upsertConversation,
  upsertMessageInPages,
  type MessagesInfiniteData,
  type MessagesPage,
} from './messageCache';
import {
  flushDeliveredReceipts,
  isDocumentActive,
  receiptTracker,
  shouldEmitReadReceipt,
} from './receipts';
import { CONVERSATIONS_QUERY_KEY, getMessagesQueryKey } from './useConversations';
import { useTypingStore } from './useTypingStore';

const MAX_CATCH_UP_PAGES = 20;
const CONTENT_TYPES = new Set([
  'text',
  'image',
  'video',
  'file',
  'audio',
  'poll',
  'checklist',
  'event',
  'location',
  'contact',
  'sticker',
]);

export function useRealtime(): void {
  const queryClient = useQueryClient();
  const router = useRouter();
  const params = useParams<{ id?: string | string[] }>();
  const userId = useAuth((s) => s.user?.id ?? null);
  const authStatus = useAuth((s) => s.status);

  const rawId = params?.id;
  const activeConvId = typeof rawId === 'string' ? rawId : null;

  const activeConvIdRef = useRef<string | null>(activeConvId);
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
  }, [activeConvId]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !userId) {
      return;
    }

    const socket = getSocket();
    let disposed = false;

    const markOpenConversationRead = (convId: string) => {
      if (!socket.connected || !isDocumentActive()) return;
      const msgData = queryClient.getQueryData<MessagesInfiniteData>(getMessagesQueryKey(convId));
      const latestId = getLatestConfirmedMessageId(msgData);
      if (!latestId) return;

      const convs = queryClient.getQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY);
      const conv = convs?.find((c) => c.id === convId);
      if (shouldEmitReadReceipt(conv, userId, latestId)) {
        socket.emit('message:read', { conversationId: convId, messageId: latestId });
      }
    };

    const flushActiveReceipts = (convId: string) => {
      const msgData = queryClient.getQueryData<MessagesInfiniteData>(getMessagesQueryKey(convId));
      if (msgData) {
        flushDeliveredReceipts(socket, convId, flattenMessages(msgData), userId);
      }
      markOpenConversationRead(convId);
    };

    const catchUpActiveConversation = async (convId: string) => {
      const key = getMessagesQueryKey(convId);
      const existingData = queryClient.getQueryData<MessagesInfiniteData>(key);
      const initialCursor = getLatestConfirmedMessageId(existingData);

      if (!initialCursor) {
        await queryClient.invalidateQueries({ queryKey: key });
        return;
      }

      let cursor: string = initialCursor;
      const collected: MessageDTO[] = [];
      try {
        for (let page = 0; page < MAX_CATCH_UP_PAGES; page += 1) {
          if (disposed) return;
          const res: MessagesPage = await apiFetch<MessagesPage>(
            `/api/conversations/${encodeURIComponent(convId)}/messages?after=${encodeURIComponent(cursor)}`,
          );
          if (res.messages.length === 0) break;
          collected.push(...res.messages);
          const last = res.messages[res.messages.length - 1];
          if (!last || !res.hasMore) break;
          cursor = last.id;
        }
      } catch {
        void queryClient.invalidateQueries({ queryKey: key });
        return;
      }

      if (disposed) return;

      if (collected.length > 0) {
        queryClient.setQueryData<MessagesInfiniteData>(key, (prev) =>
          mergeAfterMessagesInPages(prev, collected),
        );
      }

      if (activeConvIdRef.current === convId) {
        flushActiveReceipts(convId);
      } else if (collected.length > 0) {
        flushDeliveredReceipts(socket, convId, collected, userId);
      }
    };

    const syncPendingIncomingCalls = () => {
      void apiFetch<{ calls: ActiveCallDTO[] }>('/api/calls/incoming')
        .then((res) => {
          if (disposed || !Array.isArray(res.calls) || res.calls.length === 0) return;
          const store = useCallStore.getState();
          for (const call of res.calls) {
            store.setConversationActiveCall(call.conversationId, call);
          }
          if (!store.activeCall && !store.incomingCall && res.calls[0]) {
            store.setIncomingCall(res.calls[0]);
          }
        })
        .catch(() => undefined);
    };

    const flushOutbox = () => {
      if (!socket.connected || disposed) return;
      void listOutbox().then((items) => {
        for (const item of items) {
          if (disposed || !socket.connected) break;
          socket.timeout(10_000).emit('message:send', item.payload, (err, res) => {
            if (err) return;
            if (res?.ok && res.message) {
              void removeOutbox(item.clientId);
              const msgKey = getMessagesQueryKey(res.message.conversationId);
              const upserted = upsertMessageInPages(
                queryClient.getQueryData<MessagesInfiniteData>(msgKey),
                res.message,
              );
              if (upserted.data) {
                queryClient.setQueryData<MessagesInfiniteData>(msgKey, upserted.data);
              }
            } else if (res && !res.ok && res.error !== 'RATE_LIMITED' && res.error !== 'INTERNAL_ERROR') {
              void removeOutbox(item.clientId);
            }
          });
        }
      });
    };

    const onConnect = () => {
      if (!hasConnectedOnceRef.current) {
        hasConnectedOnceRef.current = true;
        const openId = activeConvIdRef.current;
        if (openId) {
          flushActiveReceipts(openId);
        }
        flushOutbox();
        syncPendingIncomingCalls();
        return;
      }
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      const openId = activeConvIdRef.current;
      void queryClient.invalidateQueries({
        queryKey: ['messages'],
        refetchType: 'none',
        predicate: (query) => query.queryKey[1] !== openId,
      });
      if (openId) {
        void catchUpActiveConversation(openId);
      }
      flushOutbox();
      syncPendingIncomingCalls();
    };

    const onDisconnect = () => {
      receiptTracker.clear();
    };

    const onMessageNew = (msg: MessageDTO) => {
      const msgKey = getMessagesQueryKey(msg.conversationId);
      const result = upsertMessageInPages(queryClient.getQueryData<MessagesInfiniteData>(msgKey), msg);
      if (result.data) {
        queryClient.setQueryData<MessagesInfiniteData>(msgKey, result.data);
      }

      const isIncomingContent =
        CONTENT_TYPES.has(msg.type) && msg.senderId !== null && msg.senderId !== userId;
      const isViewingAndFocused =
        activeConvIdRef.current === msg.conversationId && isDocumentActive();

      if (isIncomingContent && socket.connected) {
        if (!receiptTracker.hasEmitted(msg.conversationId, msg.id)) {
          receiptTracker.markEmitted(msg.conversationId, [msg.id]);
          socket.emit('message:delivered', {
            conversationId: msg.conversationId,
            messageIds: [msg.id],
          });
        }
        if (isViewingAndFocused) {
          socket.emit('message:read', {
            conversationId: msg.conversationId,
            messageId: msg.id,
          });
        }
      }

      const shouldIncrementUnread =
        isIncomingContent && !isViewingAndFocused && (result.data === undefined || result.inserted);

      if (shouldIncrementUnread && !msg.silent) {
        const convList = queryClient.getQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY);
        const conv = convList?.find((c) => c.id === msg.conversationId);
        const isMuted = Boolean(
          conv?.mutedUntil && new Date(conv.mutedUntil).getTime() > Date.now(),
        );
        const isHighlightsOnly = conv?.type === 'group' && conv?.notifyMode === 'highlights';
        const meUser = useAuth.getState().user;
        const msgLower = (msg.text ?? '').toLowerCase();
        const isHighlightMatch = Boolean(
          meUser &&
            ((meUser.name && msgLower.includes(`@${meUser.name.toLowerCase()}`)) ||
              (meUser.username && msgLower.includes(`@${meUser.username.toLowerCase()}`)) ||
              msg.replyTo?.senderId === userId),
        );
        if (!isMuted && (!isHighlightsOnly || isHighlightMatch)) {
          playMessageNotificationTone();
        }
      }

      const convResult = applyNewMessageToConversations(
        queryClient.getQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY),
        msg,
        { incrementUnread: shouldIncrementUnread },
      );

      if (convResult.found && convResult.list) {
        queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, convResult.list);
      } else {
        void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      }
    };

    const onMessageUpdated = (msg: MessageDTO) => {
      const msgKey = getMessagesQueryKey(msg.conversationId);
      const result = upsertMessageInPages(queryClient.getQueryData<MessagesInfiniteData>(msgKey), msg);
      if (result.data) {
        queryClient.setQueryData<MessagesInfiniteData>(msgKey, result.data);
      }
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) => {
        if (!prev) return prev;
        return prev.map((c) => {
          if (c.id !== msg.conversationId) return c;
          const nextLast = c.lastMessage?.id === msg.id ? msg : c.lastMessage;
          const nextPinned =
            c.pinnedMessage?.id === msg.id ? (msg.deletedAt ? null : msg) : c.pinnedMessage;
          if (nextLast === c.lastMessage && nextPinned === c.pinnedMessage) return c;
          return { ...c, lastMessage: nextLast, pinnedMessage: nextPinned };
        });
      });
    };

    const onMessageBurned = (payload: { conversationId: string; messageId: string }) => {
      const msgKey = getMessagesQueryKey(payload.conversationId);
      queryClient.setQueryData<MessagesInfiniteData>(msgKey, (prev) =>
        removeMessageFromPages(prev, payload.messageId),
      );
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
    };

    const onMessageDelivered = (payload: {
      conversationId: string;
      messageIds: string[];
      userId: string;
    }) => {
      const msgKey = getMessagesQueryKey(payload.conversationId);
      queryClient.setQueryData<MessagesInfiniteData>(msgKey, (prev) =>
        markMessagesDeliveredInPages(prev, payload.messageIds, payload.userId),
      );
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        applyDeliveredToConversations(
          prev,
          payload.conversationId,
          payload.messageIds,
          payload.userId,
        ),
      );
    };

    const onMessageRead = (payload: {
      conversationId: string;
      messageId: string;
      userId: string;
    }) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        applyReadToConversations(
          prev,
          payload.conversationId,
          payload.userId,
          payload.messageId,
          userId,
        ),
      );
    };

    const onTyping = (payload: {
      conversationId: string;
      userId: string;
      isTyping: boolean;
      mode?: 'typing' | 'recording';
    }) => {
      if (payload.userId === userId) return;
      useTypingStore
        .getState()
        .setTyping(payload.conversationId, payload.userId, payload.isTyping, payload.mode);
    };

    const onPresence = (payload: {
      userId: string;
      online: boolean;
      lastSeen: string | null;
    }) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        applyPresenceToConversations(prev, payload.userId, payload.online, payload.lastSeen),
      );
    };

    const onUserUpdated = (user: PublicUser) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        applyUserUpdatedToConversations(prev, user),
      );
      const auth = useAuth.getState();
      if (auth.user?.id === user.id && auth.accessToken) {
        auth.setSession({ user, accessToken: auth.accessToken, tabScopedDemo: auth.tabScopedDemo });
      }
    };

    const onConversationNew = (conv: ConversationDTO) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conv),
      );
    };

    const onConversationUpdated = (conv: ConversationDTO) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conv),
      );
    };

    const onConversationRemoved = (payload: { conversationId: string }) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        removeConversationFromList(prev, payload.conversationId),
      );
      queryClient.removeQueries({ queryKey: getMessagesQueryKey(payload.conversationId) });
      useTypingStore.getState().clearConversation(payload.conversationId);

      if (activeConvIdRef.current === payload.conversationId) {
        toast.info('You are no longer in this group');
        router.replace('/chat');
      }
    };

    const dismissLocalIncoming = (callId: string) => {
      const store = useCallStore.getState();
      if (!callId || store.incomingCall?.callId === callId) {
        store.setIncomingCall(null);
        stopAllRingtones();
      }
      if (typeof window !== 'undefined') {
        window.RelayNative?.dismissIncomingCall?.(callId);
      }
    };

    const prevCallDismissed =
      typeof window !== 'undefined' ? window.__relayCallDismissed : undefined;
    if (typeof window !== 'undefined') {
      window.__relayCallDismissed = dismissLocalIncoming;
    }

    const onCallIncoming = (call: ActiveCallDTO) => {
      const store = useCallStore.getState();
      store.setConversationActiveCall(call.conversationId, call);
      if (store.activeCall) return;
      store.setIncomingCall(call);
      if (
        typeof window !== 'undefined' &&
        (document.hidden || !document.hasFocus()) &&
        window.RelayNative?.showIncomingCall
      ) {
        const caller =
          call.participants.find((p) => p.userId === call.initiatorId) ?? call.participants[0];
        window.RelayNative.showIncomingCall({
          callId: call.callId,
          callerName: caller?.name ?? 'allgood? Caller',
          kind: call.kind,
          conversationId: call.conversationId,
        });
      }
    };

    const onCallDismiss = (payload: {
      callId: string;
      conversationId: string;
      reason: 'answered' | 'declined';
    }) => {
      dismissLocalIncoming(payload.callId);
    };

    const onCallParticipantJoined = (payload: {
      callId: string;
      conversationId: string;
      participant: CallParticipantDTO;
      participants: CallParticipantDTO[];
    }) => {
      const store = useCallStore.getState();
      store.updateParticipantJoined(payload.participant, payload.participants);
      const existing = store.activeCallsByConv[payload.conversationId];
      if (existing && existing.callId === payload.callId) {
        const joinedIds = new Set(payload.participants.map((p) => p.userId));
        store.setConversationActiveCall(payload.conversationId, {
          ...existing,
          participants: payload.participants,
          connectedAt: existing.connectedAt ?? new Date().toISOString(),
          ringingTargets: existing.ringingTargets?.filter((t) => !joinedIds.has(t.userId)),
        });
      }
      if (callManager.isForCurrentCall(payload.callId)) {
        void callManager.onParticipantJoined(payload.callId, payload.participant.userId);
      }
    };

    const onCallParticipantLeft = (payload: {
      callId: string;
      conversationId: string;
      userId: string;
    }) => {
      if (callManager.isForCurrentCall(payload.callId)) {
        callManager.onParticipantLeft(payload.userId);
      }
    };

    const onCallOffer = (payload: { callId: string; fromUserId: string; sdp: CallSdpInput['sdp'] }) => {
      if (callManager.isForCurrentCall(payload.callId)) {
        void callManager.onOffer(payload.callId, payload.fromUserId, payload.sdp as RTCSessionDescriptionInit);
      }
    };

    const onCallAnswer = (payload: { callId: string; fromUserId: string; sdp: CallSdpInput['sdp'] }) => {
      if (callManager.isForCurrentCall(payload.callId)) {
        void callManager.onAnswer(payload.fromUserId, payload.sdp as RTCSessionDescriptionInit);
      }
    };

    const onCallIce = (payload: {
      callId: string;
      fromUserId: string;
      candidate: CallIceInput['candidate'];
    }) => {
      if (callManager.isForCurrentCall(payload.callId)) {
        void callManager.onIce(payload.fromUserId, payload.candidate as RTCIceCandidateInit);
      }
    };

    const onCallMediaState = (payload: {
      callId: string;
      userId: string;
      mediaState: CallMediaStateDTO;
    }) => {
      useCallStore.getState().updateParticipantMedia(payload.userId, payload.mediaState);
    };

    const onCallCollab = (payload: {
      callId: string;
      fromUserId: string;
      kind: CallCollabInput['kind'];
      payload: unknown;
    }) => {
      if (callManager.isForCurrentCall(payload.callId)) {
        callManager.onRemoteCollab(payload.kind, payload.payload, payload.fromUserId);
      }
    };

    const onCallFull = () => {
      toast.error('Call is full (max 4 participants)');
    };

    const onCallEnded = (payload: {
      callId: string;
      conversationId: string;
      reason: 'ended' | 'declined' | 'missed' | 'canceled';
    }) => {
      const store = useCallStore.getState();
      if (store.activeCallsByConv[payload.conversationId]?.callId === payload.callId) {
        store.setConversationActiveCall(payload.conversationId, null);
      }
      if (store.incomingCall?.callId === payload.callId) {
        store.setIncomingCall(null);
        stopAllRingtones();
      }
      if (typeof window !== 'undefined') {
        window.RelayNative?.dismissIncomingCall?.(payload.callId);
      }
      if (callManager.isForCurrentCall(payload.callId)) {
        callManager.cleanup();
        if (payload.reason === 'declined') toast.info('Call declined');
        else if (payload.reason === 'missed') toast.info('No answer');
      }
    };

    const onFocusOrVisibility = () => {
      const openId = activeConvIdRef.current;
      if (openId) {
        markOpenConversationRead(openId);
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncPendingIncomingCalls();
      }
    };

    const onConversationCallActive = (payload: {
      conversationId: string;
      call: ActiveCallDTO | null;
    }) => {
      useCallStore.getState().setConversationActiveCall(payload.conversationId, payload.call);
    };

    const onReminderDue = (reminder: MessageReminderDTO) => {
      toast.info(`Reminder: ${reminder.note || reminder.messagePreview}`, {
        duration: 10_000,
        action: {
          label: 'Open chat',
          onClick: () => router.push(`/chat/${reminder.conversationId}`),
        },
      });
    };

    const onScamAlert = (alert: ScamAlertEventDTO) => {
      toast.error(
        `🛡️ Family Scam Shield Alert: ${alert.fromUserName} may face a ${alert.category.replace(/_/g, ' ')} (${alert.score}/100) during a ${alert.source}.`,
        {
          duration: 15_000,
          action: alert.conversationId
            ? {
                label: 'Open chat',
                onClick: () => router.push(`/chat/${alert.conversationId}`),
              }
            : undefined,
        },
      );
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', onMessageNew);
    socket.on('message:updated', onMessageUpdated);
    socket.on('message:burned', onMessageBurned);
    socket.on('message:delivered', onMessageDelivered);
    socket.on('message:read', onMessageRead);
    socket.on('typing', onTyping);
    socket.on('presence', onPresence);
    socket.on('user:updated', onUserUpdated);
    socket.on('conversation:new', onConversationNew);
    socket.on('conversation:updated', onConversationUpdated);
    socket.on('conversation:removed', onConversationRemoved);
    socket.on('call:incoming', onCallIncoming);
    socket.on('call:participant-joined', onCallParticipantJoined);
    socket.on('call:participant-left', onCallParticipantLeft);
    socket.on('call:offer', onCallOffer);
    socket.on('call:answer', onCallAnswer);
    socket.on('call:ice', onCallIce);
    socket.on('call:media-state', onCallMediaState);
    socket.on('call:collab', onCallCollab);
    socket.on('call:full', onCallFull);
    socket.on('call:ended', onCallEnded);
    socket.on('call:dismiss', onCallDismiss);
    socket.on('conversation:call-active', onConversationCallActive);
    socket.on('reminder:due', onReminderDue);
    socket.on('safety:scam-alert', onScamAlert);

    const onOnline = () => {
      flushOutbox();
    };

    window.addEventListener('focus', onFocusOrVisibility);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onFocusOrVisibility);

    return () => {
      disposed = true;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new', onMessageNew);
      socket.off('message:updated', onMessageUpdated);
      socket.off('message:burned', onMessageBurned);
      socket.off('message:delivered', onMessageDelivered);
      socket.off('message:read', onMessageRead);
      socket.off('typing', onTyping);
      socket.off('presence', onPresence);
      socket.off('user:updated', onUserUpdated);
      socket.off('conversation:new', onConversationNew);
      socket.off('conversation:updated', onConversationUpdated);
      socket.off('conversation:removed', onConversationRemoved);
      socket.off('call:incoming', onCallIncoming);
      socket.off('call:participant-joined', onCallParticipantJoined);
      socket.off('call:participant-left', onCallParticipantLeft);
      socket.off('call:offer', onCallOffer);
      socket.off('call:answer', onCallAnswer);
      socket.off('call:ice', onCallIce);
      socket.off('call:media-state', onCallMediaState);
      socket.off('call:collab', onCallCollab);
      socket.off('call:full', onCallFull);
      socket.off('call:ended', onCallEnded);
      socket.off('call:dismiss', onCallDismiss);
      if (typeof window !== 'undefined') {
        if (prevCallDismissed) window.__relayCallDismissed = prevCallDismissed;
        else delete window.__relayCallDismissed;
      }
      socket.off('conversation:call-active', onConversationCallActive);
      socket.off('reminder:due', onReminderDue);
      socket.off('safety:scam-alert', onScamAlert);

      window.removeEventListener('focus', onFocusOrVisibility);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      callManager.cleanup();
      useTypingStore.getState().clearAll();
      receiptTracker.clear();
      hasConnectedOnceRef.current = false;
      disconnectSocket();
    };
  }, [authStatus, queryClient, router, userId]);
}
