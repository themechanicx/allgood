import type { QueryClient } from '@tanstack/react-query';
import { useTypingStore } from '@/features/chat/useTypingStore';
import { disconnectSocket } from '@/lib/socket';

export function resetClientSessionState(queryClient: QueryClient): void {
  disconnectSocket();
  useTypingStore.getState().clearAll();
  queryClient.clear();
}
