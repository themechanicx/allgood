'use client';

import { useCallback, useMemo } from 'react';
import type { ConversationDTO, MessageDTO, SendMessageInput } from '@chat/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import {
  enqueueOutbox,
  loadMessagesCache,
  removeOutbox,
  saveMessagesCache,
} from '@/lib/offlineDb';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import {
  applyNewMessageToConversations,
  flattenMessages,
  getLatestConfirmedMessageId,
  removeMessageFromPages,
  updateLocalMessageFlags,
  upsertMessageInPages,
  type MessagesInfiniteData,
  type MessagesPage,
} from './messageCache';
import type { LocalMessage } from './ticks';
import { CONVERSATIONS_QUERY_KEY, getMessagesQueryKey } from './useConversations';

const SEND_ACK_TIMEOUT_MS = 12_000;

function formatSendError(code: string | undefined): string {
  switch (code) {
    case 'RATE_LIMITED':
      return 'Sending too quickly — please wait a moment and retry.';
    case 'FORBIDDEN':
      return 'You are no longer a member of this conversation.';
    case 'BLOCKED':
      return 'You cannot message this user right now.';
    case 'VALIDATION_ERROR':
      return 'Message could not be sent (check length and try again).';
    case 'ENCRYPTION_REQUIRED':
      return 'Secret Chats only support encrypted text messages right now.';
    default:
      return 'Message failed to send. Tap Retry to try again.';
  }
}

export function useMessages(conversationId: string, opts?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const meId = useAuth((s) => s.user?.id ?? null);
  const authStatus = useAuth((s) => s.status);
  const queryKey = useMemo(() => getMessagesQueryKey(conversationId), [conversationId]);
  const enabled = authStatus === 'authenticated' && Boolean(conversationId) && (opts?.enabled ?? true);

  const query = useInfiniteQuery<
    MessagesPage,
    Error,
    MessagesInfiniteData,
    ReturnType<typeof getMessagesQueryKey>,
    string | undefined
  >({
    queryKey,
    initialPageParam: undefined,
    enabled,
    queryFn: async ({ pageParam }) => {
      const qs = pageParam ? `?before=${encodeURIComponent(pageParam)}` : '';
      try {
        const page = await apiFetch<MessagesPage>(
          `/api/conversations/${encodeURIComponent(conversationId)}/messages${qs}`,
        );
        if (!pageParam) {
          void saveMessagesCache(conversationId, page.messages);
        }
        return page;
      } catch (err) {
        if (!pageParam) {
          const cached = await loadMessagesCache(conversationId);
          if (cached.length > 0) {
            return { messages: cached, hasMore: false };
          }
        }
        throw err;
      }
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

  const markConfirmed = useCallback(
    (confirmed: MessageDTO) => {
      queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
        upsertMessageInPages(prev, confirmed).data,
      );
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) => {
        const result = applyNewMessageToConversations(prev, confirmed, {
          incrementUnread: false,
        });
        return result.list;
      });
    },
    [queryClient, queryKey],
  );

  const emitPayload = useCallback(
    (payload: SendMessageInput) => {
      const socket = getSocket();

      const markFailed = (errorCode?: string) => {
        queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
          updateLocalMessageFlags(prev, payload.clientId, { pending: false, failed: true }),
        );
        if (errorCode) {
          toast.error(formatSendError(errorCode));
        }
      };

      if (!socket.connected || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        void enqueueOutbox({
          clientId: payload.clientId,
          conversationId: payload.conversationId,
          payload,
          createdAt: new Date().toISOString(),
        });
        toast.info('Queued offline — will send automatically when connected');
        return;
      }

      socket.timeout(SEND_ACK_TIMEOUT_MS).emit('message:send', payload, (err, res) => {
        if (err) {
          void enqueueOutbox({
            clientId: payload.clientId,
            conversationId: payload.conversationId,
            payload,
            createdAt: new Date().toISOString(),
          });
          markFailed('TIMEOUT');
          return;
        }
        if (!res || !res.ok) {
          markFailed(res?.error);
          return;
        }
        void removeOutbox(payload.clientId);
        markConfirmed(res.message);
      });
    },
    [markConfirmed, queryClient, queryKey],
  );

  const sendMessage = useCallback(
    (
      rawText: string,
      opts?: {
        replyToId?: string;
        ephemeralTtlSec?: 30 | 300;
        silent?: boolean;
      },
    ): boolean => {
      const text = rawText.trim();
      if (!text || !meId) return false;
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
        ephemeral: opts?.ephemeralTtlSec
          ? { ttlSeconds: opts.ephemeralTtlSec, expiresAt: null }
          : null,
        silent: Boolean(opts?.silent),
        pending: true,
        failed: false,
      };

      queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
        upsertMessageInPages(prev, optimistic).data,
      );

      emitPayload({
        conversationId,
        clientId,
        type: 'text',
        text,
        replyToId: opts?.replyToId,
        ephemeralTtlSec: opts?.ephemeralTtlSec,
        silent: opts?.silent,
      });
      return true;
    },
    [conversationId, emitPayload, meId, queryClient, queryKey],
  );

  const sendRichMessage = useCallback(
    (
      input: Omit<SendMessageInput, 'conversationId' | 'clientId'>,
      previewUrl?: string,
    ): boolean => {
      if (!meId) return false;
      if (!queryClient.getQueryData<MessagesInfiniteData>(queryKey)) return false;

      const clientId = crypto.randomUUID();
      const msgType = input.type ?? 'text';
      const optimistic: LocalMessage = {
        id: clientId,
        conversationId,
        senderId: meId,
        type: msgType,
        text: input.text ?? '',
        clientId,
        createdAt: new Date().toISOString(),
        deliveredTo: [],
        attachment: input.attachment
          ? { ...input.attachment, url: previewUrl ?? '' }
          : null,
        poll: input.poll
          ? {
              question: input.poll.question,
              allowMultiple: Boolean(input.poll.allowMultiple),
              options: input.poll.options.map((t, i) => ({ id: `tmp_${i}`, text: t, voterIds: [] })),
            }
          : null,
        checklist: input.checklist
          ? {
              title: input.checklist.title,
              items: input.checklist.items.map((t, i) => ({
                id: `tmp_chk_${i}`,
                text: t,
                done: false,
              })),
            }
          : null,
        ...(input.viewOnce ? { viewOnce: true, viewOnceState: 'sent' as const } : {}),
        ephemeral: input.ephemeralTtlSec
          ? { ttlSeconds: input.ephemeralTtlSec, expiresAt: null }
          : null,
        location: input.location ?? null,
        contactCard: input.contactCard ?? null,
        sticker: input.sticker ?? null,
        event: input.event
          ? {
              title: input.event.title,
              description: input.event.description,
              startsAt: input.event.startsAt,
              location: input.event.location,
              rsvps: { going: [], maybe: [], declined: [] },
            }
          : null,
        silent: Boolean(input.silent),
        pending: true,
        failed: false,
      };

      queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
        upsertMessageInPages(prev, optimistic).data,
      );

      emitPayload({
        conversationId,
        clientId,
        ...input,
      });
      return true;
    },
    [conversationId, emitPayload, meId, queryClient, queryKey],
  );

  const editMessage = useCallback(
    (messageId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      getSocket().emit('message:edit', { conversationId, messageId, text: trimmed }, (res) => {
        if (!res?.ok) {
          toast.error(res?.error === 'EDIT_WINDOW_EXPIRED' ? 'Edit window expired (15 min)' : 'Could not edit message');
          return;
        }
        if (res.message) markConfirmed(res.message);
      });
    },
    [conversationId, markConfirmed],
  );

  const deleteMessage = useCallback(
    (messageId: string) => {
      getSocket().emit('message:delete', { conversationId, messageId }, (res) => {
        if (!res?.ok) {
          toast.error('Could not unsend message');
          return;
        }
        if (res.message) markConfirmed(res.message);
      });
    },
    [conversationId, markConfirmed],
  );

  const deleteMessageForMe = useCallback(
    async (messageId: string) => {
      try {
        await apiFetch(
          `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/for-me`,
          { method: 'DELETE' },
        );
        queryClient.setQueryData<MessagesInfiniteData>(queryKey, (prev) =>
          removeMessageFromPages(prev, messageId),
        );
        void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
        toast.success('Deleted for you');
      } catch {
        toast.error('Could not delete message');
      }
    },
    [conversationId, queryClient, queryKey],
  );

  const reactMessage = useCallback(
    (messageId: string, emoji: string) => {
      getSocket().emit('message:react', { conversationId, messageId, emoji }, (res) => {
        if (res?.ok && res.message) markConfirmed(res.message);
      });
    },
    [conversationId, markConfirmed],
  );

  const votePoll = useCallback(
    (messageId: string, optionId: string) => {
      getSocket().emit('poll:vote', { conversationId, messageId, optionId }, (res) => {
        if (res?.ok && res.message) markConfirmed(res.message);
      });
    },
    [conversationId, markConfirmed],
  );

  const revealMessage = useCallback(
    (messageId: string) => {
      getSocket().emit('message:reveal', { conversationId, messageId }, (res) => {
        if (res?.ok && res.message) markConfirmed(res.message);
      });
    },
    [conversationId, markConfirmed],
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

      emitPayload({
        conversationId,
        clientId: target.clientId,
        type:
          target.type === 'image' ||
          target.type === 'video' ||
          target.type === 'file' ||
          target.type === 'audio' ||
          target.type === 'poll' ||
          target.type === 'checklist' ||
          target.type === 'event' ||
          target.type === 'location' ||
          target.type === 'contact' ||
          target.type === 'sticker'
            ? target.type
            : 'text',
        text: target.text,
        replyToId: target.replyTo?.id,
        event: target.event
          ? {
              title: target.event.title,
              description: target.event.description,
              startsAt: target.event.startsAt,
              location: target.event.location,
            }
          : undefined,
        location: target.location ?? undefined,
        contactCard: target.contactCard ?? undefined,
        sticker: target.sticker ?? undefined,
        attachment: target.attachment
          ? {
              key: target.attachment.key,
              name: target.attachment.name,
              size: target.attachment.size,
              mime: target.attachment.mime,
              durationSec: target.attachment.durationSec,
            }
          : undefined,
        poll: target.poll
          ? {
              question: target.poll.question,
              options: target.poll.options.map((o) => o.text),
              allowMultiple: target.poll.allowMultiple,
            }
          : undefined,
        checklist: target.checklist
          ? {
              title: target.checklist.title,
              items: target.checklist.items.map((i) => i.text),
            }
          : undefined,
        viewOnce: target.viewOnce || undefined,
        ephemeralTtlSec:
          target.ephemeral?.ttlSeconds === 30 || target.ephemeral?.ttlSeconds === 300
            ? target.ephemeral.ttlSeconds
            : undefined,
        silent: target.silent,
      });
    },
    [conversationId, emitPayload, queryClient, queryKey],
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
    sendRichMessage,
    editMessage,
    deleteMessage,
    deleteMessageForMe,
    reactMessage,
    votePoll,
    revealMessage,
    retryMessage,
  };
}
