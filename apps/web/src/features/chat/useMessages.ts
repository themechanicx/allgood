'use client';

import { useCallback, useMemo } from 'react';
import type { ConversationDTO, MessageDTO } from '@chat/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import {
  applyNewMessageToConversations,
  flattenMessages,
  getLatestConfirmedMessageId,
  updateLocalMessageFlags,
  upsertMessageInPages,
  type MessagesInfiniteData,
  type MessagesPage,
} from './messageCache';
import type { LocalMessage } from './ticks';
import { CONVERSATIONS_QUERY_KEY, getMessagesQueryKey } from './useConversations';

const SEND_ACK_TIMEOUT_MS = 10_000;

function formatSendError(code: string | undefined): string {
  switch (code) {
    case 'RATE_LIMITED':
      return 'Sending too quickly — please wait a moment and retry.';
    case 'FORBIDDEN':
      return 'You are no longer a member of this conversation.';
    case 'VALIDATION_ERROR':
      return 'Message could not be sent (check length and try again).';
    default:
      return 'Message failed to send. Tap Retry to try again.';
  }
}

export function useMessages(conversationId: string) {
  const queryClient = useQueryClient();
  const meId = useAuth((s) => s.user?.id ?? null);
  const authStatus = useAuth((s) => s.status);
  const queryKey = useMemo(() => getMessagesQueryKey(conversationId), [conversationId]);

  const query = useInfiniteQuery<
    MessagesPage,
    Error,
    MessagesInfiniteData,
    ReturnType<typeof getMessagesQueryKey>,
    string | undefined
  >({
    queryKey,
    initialPageParam: undefined,
    enabled: authStatus === 'authenticated' && Boolean(conversationId),
    queryFn: ({ pageParam }) => {
      const qs = pageParam ? `?before=${encodeURIComponent(pageParam)}` : '';
      return apiFetch<MessagesPage>(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages${qs}`,
      );
    },
    getNextPageParam: (lastPage) => {
      if (!lastPage.hasMore || lastPage.messages.length === 0) {
        return undefined;
      }
      return lastPage.messages[0]?.id;
    },
  });

  const messages = useMemo(() => flattenMessages(query.data), [query.data]);
  const latestConfirmedId = useMemo(() => getLatestConfirmedMessageId(query.data), [query.data]);

  const emitMessage = useCallback(
    (clientId: string, text: string) => {
      const socket = getSocket();

      const markFailed = (errorCode?: string) => {
        queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
          updateLocalMessageFlags(prev, clientId, { pending: false, failed: true }),
        );
        if (errorCode) {
          toast.error(formatSendError(errorCode));
        }
      };

      const markConfirmed = (confirmed: MessageDTO) => {
        queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
          upsertMessageInPages(prev, confirmed).data,
        );
        queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) => {
          const result = applyNewMessageToConversations(prev, confirmed, {
            incrementUnread: false,
          });
          return result.list;
        });
      };

      if (!socket.connected) {
        markFailed();
        return;
      }

      socket.timeout(SEND_ACK_TIMEOUT_MS).emit(
        'message:send',
        { conversationId, clientId, text },
        (err, res) => {
          if (err) {
            markFailed('TIMEOUT');
            return;
          }
          if (!res || !res.ok) {
            markFailed(res?.error);
            return;
          }
          markConfirmed(res.message);
        },
      );
    },
    [conversationId, queryClient, queryKey],
  );

  const sendMessage = useCallback(
    (rawText: string): boolean => {
      const text = rawText.trim();
      if (!text || !meId) return false;
      // Guard against sending before the initial history page has populated cache.
      if (!queryClient.getQueryData<MessagesInfiniteData>(queryKey)) return false;

      const clientId = crypto.randomUUID();
      const optimistic: LocalMessage = {
        id: clientId,
        conversationId,
        senderId: meId,
        type: 'text',
        text,
        clientId,
        createdAt: new Date().toISOString(),
        deliveredTo: [],
        pending: true,
        failed: false,
      };

      queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
        upsertMessageInPages(prev, optimistic).data,
      );

      emitMessage(clientId, text);
      return true;
    },
    [conversationId, emitMessage, meId, queryClient, queryKey],
  );

  const retryMessage = useCallback(
    (clientId: string) => {
      const current = queryClient.getQueryData<MessagesInfiniteData>(queryKey);
      const flat = flattenMessages(current);
      const target = flat.find((msg) => msg.clientId === clientId && msg.failed);
      if (!target) return;

      queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
        updateLocalMessageFlags(prev, clientId, { pending: true, failed: false }),
      );

      emitMessage(target.clientId, target.text);
    },
    [emitMessage, queryClient, queryKey],
  );

  const loadOlder = useCallback(async () => {
    if (!query.hasNextPage || query.isFetchingNextPage) return;
    await query.fetchNextPage();
  }, [query]);

  return {
    messages,
    latestConfirmedId,
    hasMore: Boolean(query.hasNextPage),
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    isFetchingOlder: query.isFetchingNextPage,
    refetch: query.refetch,
    loadOlder,
    sendMessage,
    retryMessage,
  };
}
