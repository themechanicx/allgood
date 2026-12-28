import type { QueryClient } from '@tanstack/react-query';
import { useTypingStore } from '@/features/chat/useTypingStore';
import { useChatLockStore } from '@/lib/chatLock';
import { clearOfflineCache } from '@/lib/offlineDb';
import { disconnectSocket } from '@/lib/socket';
import { useNavStore } from '@/stores/nav';

export function resetClientSessionState(queryClient: QueryClient): void {
  disconnectSocket();
  useTypingStore.getState().clearAll();
  useNavStore.getState().setActiveSection('chats');
  useChatLockStore.getState().lockAll();
  queryClient.clear();
  void clearOfflineCache();
}
