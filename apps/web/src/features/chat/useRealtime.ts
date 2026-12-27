'use client';

import { useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { ConversationDTO, MessageDTO } from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { disconnectSocket, getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import {
  applyDeliveredToConversations,
  applyNewMessageToConversations,
  applyPresenceToConversations,
  applyReadToConversations,
  getLatestConfirmedMessageId,
  markMessagesDeliveredInPages,
  mergeAfterMessagesInPages,
  removeConversationFromList,
  upsertConversation,
  upsertMessageInPages,
  type MessagesInfiniteData,
  type MessagesPage,
} from './messageCache';
import { compareObjectIds } from './ticks';
import { CONVERSATIONS_QUERY_KEY, getMessagesQueryKey } from './useConversations';
import { useTypingStore } from './useTypingStore';

const MAX_CATCH_UP_PAGES = 20;
const DELIVERED_BATCH_SIZE = 100;

function isDocumentActive(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    document.hasFocus()
  );
}

function emitDeliveredBatches(
  socket: ReturnType<typeof getSocket>,
  conversationId: string,
  messageIds: string[],
) {
  for (let i = 0; i < messageIds.length; i += DELIVERED_BATCH_SIZE) {
    const batch = messageIds.slice(i, i + DELIVERED_BATCH_SIZE);
    if (batch.length > 0) {
      socket.emit('message:delivered', { conversationId, messageIds: batch });
    }
  }
}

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
      if (!isDocumentActive()) return;
      const msgData = queryClient.getQueryData<MessagesInfiniteData>(getMessagesQueryKey(convId));
      const latestId = getLatestConfirmedMessageId(msgData);
      if (!latestId) return;

      const convs = queryClient.getQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY);
      const conv = convs?.find((c) => c.id === convId);
      const meMember = conv?.members.find((m) => m.user.id === userId);
      if (
        !meMember ||
        meMember.lastReadMessageId === null ||
        compareObjectIds(meMember.lastReadMessageId, latestId) < 0 ||
        (conv && conv.unreadCount > 0)
      ) {
        socket.emit('message:read', { conversationId: convId, messageId: latestId });
      }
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
        // Fallback to invalidation if catch-up cursor request fails (e.g. removed from group).
        void queryClient.invalidateQueries({ queryKey: key });
        return;
      }

      if (disposed || collected.length === 0) return;

      queryClient.setQueryData<MessagesInfiniteData>(key, (prev) =>
        mergeAfterMessagesInPages(prev, collected),
      );

      const undelivered = collected
        .filter(
          (msg) =>
            msg.type === 'text' &&
            msg.senderId !== null &&
            msg.senderId !== userId &&
            !msg.deliveredTo.includes(userId),
        )
        .map((msg) => msg.id);

      if (undelivered.length > 0) {
        emitDeliveredBatches(socket, convId, undelivered);
      }

      if (activeConvIdRef.current === convId && isDocumentActive()) {
        const newest = collected[collected.length - 1];
        if (newest) {
          socket.emit('message:read', { conversationId: convId, messageId: newest.id });
        }
      }
    };

    const onConnect = () => {
      if (!hasConnectedOnceRef.current) {
        hasConnectedOnceRef.current = true;
        return;
      }
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      const openId = activeConvIdRef.current;
      if (openId) {
        void catchUpActiveConversation(openId);
      }
    };

    const onMessageNew = (msg: MessageDTO) => {
      const msgKey = getMessagesQueryKey(msg.conversationId);
      const result = upsertMessageInPages(queryClient.getQueryData<MessagesInfiniteData>(msgKey), msg);
      if (result.data) {
        queryClient.setQueryData<MessagesInfiniteData>(msgKey, result.data);
      }

      const isIncomingText =
        msg.type === 'text' && msg.senderId !== null && msg.senderId !== userId;
      const isViewingAndFocused =
        activeConvIdRef.current === msg.conversationId && isDocumentActive();

      if (isIncomingText) {
        socket.emit('message:delivered', {
          conversationId: msg.conversationId,
          messageIds: [msg.id],
        });
        if (isViewingAndFocused) {
          socket.emit('message:read', {
            conversationId: msg.conversationId,
            messageId: msg.id,
          });
        }
      }

      const shouldIncrementUnread =
        isIncomingText && !isViewingAndFocused && (result.data === undefined || result.inserted);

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
    }) => {
      if (payload.userId === userId) return;
      useTypingStore
        .getState()
        .setTyping(payload.conversationId, payload.userId, payload.isTyping);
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

    const onFocusOrVisibility = () => {
      const openId = activeConvIdRef.current;
      if (openId) {
        markOpenConversationRead(openId);
      }
    };

    socket.on('connect', onConnect);
    socket.on('message:new', onMessageNew);
    socket.on('message:delivered', onMessageDelivered);
    socket.on('message:read', onMessageRead);
    socket.on('typing', onTyping);
    socket.on('presence', onPresence);
    socket.on('conversation:new', onConversationNew);
    socket.on('conversation:updated', onConversationUpdated);
    socket.on('conversation:removed', onConversationRemoved);

    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);

    return () => {
      disposed = true;
      socket.off('connect', onConnect);
      socket.off('message:new', onMessageNew);
      socket.off('message:delivered', onMessageDelivered);
      socket.off('message:read', onMessageRead);
      socket.off('typing', onTyping);
      socket.off('presence', onPresence);
      socket.off('conversation:new', onConversationNew);
      socket.off('conversation:updated', onConversationUpdated);
      socket.off('conversation:removed', onConversationRemoved);

      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      useTypingStore.getState().clearAll();
      hasConnectedOnceRef.current = false;
      disconnectSocket();
    };
  }, [authStatus, queryClient, router, userId]);
}
