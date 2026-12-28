'use client';

import type {
  AddMembersInput,
  ConversationDTO,
  ConversationMetaInput,
  CreateDirectInput,
  CreateGroupInput,
  UpdateGroupInput,
} from '@chat/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { loadConversationsCache, saveConversationsCache } from '@/lib/offlineDb';
import { useAuth } from '@/stores/auth';
import { removeConversationFromList, upsertConversation } from './messageCache';
import { useTypingStore } from './useTypingStore';

export const CONVERSATIONS_QUERY_KEY = ['conversations'] as const;

export function getMessagesQueryKey(conversationId: string) {
  return ['messages', conversationId] as const;
}

export function useConversations() {
  const status = useAuth((s) => s.status);
  const query = useQuery({
    queryKey: CONVERSATIONS_QUERY_KEY,
    queryFn: async () => {
      try {
        const list = await apiFetch<ConversationDTO[]>('/api/conversations');
        void saveConversationsCache(list);
        return list;
      } catch (err) {
        const cached = await loadConversationsCache();
        if (cached.length > 0) return cached;
        throw err;
      }
    },
    enabled: status === 'authenticated',
  });

  return query;
}

export function useCreateDirectConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDirectInput) =>
      apiFetch<ConversationDTO>('/api/conversations/direct', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useCreateGroupConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateGroupInput) =>
      apiFetch<ConversationDTO>('/api/conversations/group', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useRenameGroup(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateGroupInput) =>
      apiFetch<ConversationDTO>(`/api/conversations/${encodeURIComponent(conversationId)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function usePinMessage(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string | null) =>
      apiFetch<ConversationDTO>(`/api/conversations/${encodeURIComponent(conversationId)}/pin`, {
        method: 'PATCH',
        body: JSON.stringify({ messageId }),
      }),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useAddGroupMembers(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AddMembersInput) =>
      apiFetch<ConversationDTO>(
        `/api/conversations/${encodeURIComponent(conversationId)}/members`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useRemoveGroupMember(conversationId: string) {
  const queryClient = useQueryClient();
  const meId = useAuth((s) => s.user?.id);

  return useMutation({
    mutationFn: (userId: string) =>
      apiFetch<ConversationDTO | undefined>(
        `/api/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}`,
        {
          method: 'DELETE',
        },
      ),
    onSuccess: (conversation, userId) => {
      if (!conversation || userId === meId) {
        queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
          removeConversationFromList(prev, conversationId),
        );
        queryClient.removeQueries({ queryKey: getMessagesQueryKey(conversationId) });
        useTypingStore.getState().clearConversation(conversationId);
        return;
      }
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useMarkUnread(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (unread: boolean) =>
      apiFetch<ConversationDTO>(
        `/api/conversations/${encodeURIComponent(conversationId)}/unread`,
        {
          method: 'PATCH',
          body: JSON.stringify({ unread }),
        },
      ),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useUpdateConversationMeta(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ConversationMetaInput) =>
      apiFetch<ConversationDTO>(
        `/api/conversations/${encodeURIComponent(conversationId)}/meta`,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      ),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}

export function useClearChat(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<ConversationDTO>(
        `/api/conversations/${encodeURIComponent(conversationId)}/clear`,
        { method: 'POST' },
      ),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
      queryClient.setQueryData(getMessagesQueryKey(conversationId), undefined);
      void queryClient.invalidateQueries({ queryKey: getMessagesQueryKey(conversationId) });
    },
  });
}

export function useDeleteChat(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<void>(`/api/conversations/${encodeURIComponent(conversationId)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        removeConversationFromList(prev, conversationId),
      );
      queryClient.removeQueries({ queryKey: getMessagesQueryKey(conversationId) });
      useTypingStore.getState().clearConversation(conversationId);
    },
  });
}

export function usePromoteGroupAdmin(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      apiFetch<ConversationDTO>(
        `/api/conversations/${encodeURIComponent(conversationId)}/admins/${encodeURIComponent(userId)}`,
        {
          method: 'POST',
        },
      ),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        upsertConversation(prev, conversation),
      );
    },
  });
}
