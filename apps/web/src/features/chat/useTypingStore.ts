'use client';

import { create } from 'zustand';

const TYPING_AUTO_CLEAR_MS = 5000;
const EMPTY_LIST: string[] = [];

const timerMap = new Map<string, ReturnType<typeof setTimeout>>();

function timerKey(conversationId: string, userId: string): string {
  return `${conversationId}:${userId}`;
}

interface TypingState {
  typingByConv: Record<string, string[]>;
  setTyping: (conversationId: string, userId: string, isTyping: boolean) => void;
  clearConversation: (conversationId: string) => void;
  clearAll: () => void;
}

export const useTypingStore = create<TypingState>((set) => ({
  typingByConv: {},

  setTyping(conversationId, userId, isTyping) {
    const key = timerKey(conversationId, userId);
    const existingTimer = timerMap.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timerMap.delete(key);
    }

    if (isTyping) {
      const timer = setTimeout(() => {
        timerMap.delete(key);
        set((state) => {
          const list = state.typingByConv[conversationId];
          if (!list || !list.includes(userId)) return state;
          const next = list.filter((id) => id !== userId);
          if (next.length === 0) {
            const copy = { ...state.typingByConv };
            delete copy[conversationId];
            return { typingByConv: copy };
          }
          return {
            typingByConv: {
              ...state.typingByConv,
              [conversationId]: next,
            },
          };
        });
      }, TYPING_AUTO_CLEAR_MS);
      timerMap.set(key, timer);

      set((state) => {
        const current = state.typingByConv[conversationId] ?? EMPTY_LIST;
        if (current.includes(userId)) return state;
        return {
          typingByConv: {
            ...state.typingByConv,
            [conversationId]: [...current, userId],
          },
        };
      });
      return;
    }

    set((state) => {
      const current = state.typingByConv[conversationId];
      if (!current || !current.includes(userId)) return state;
      const next = current.filter((id) => id !== userId);
      if (next.length === 0) {
        const copy = { ...state.typingByConv };
        delete copy[conversationId];
        return { typingByConv: copy };
      }
      return {
        typingByConv: {
          ...state.typingByConv,
          [conversationId]: next,
        },
      };
    });
  },

  clearConversation(conversationId) {
    const prefix = `${conversationId}:`;
    for (const [key, timer] of timerMap.entries()) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        timerMap.delete(key);
      }
    }
    set((state) => {
      if (!(conversationId in state.typingByConv)) return state;
      const copy = { ...state.typingByConv };
      delete copy[conversationId];
      return { typingByConv: copy };
    });
  },

  clearAll() {
    for (const timer of timerMap.values()) {
      clearTimeout(timer);
    }
    timerMap.clear();
    set({ typingByConv: {} });
  },
}));

export function selectTypingUsers(conversationId: string): (state: TypingState) => string[] {
  return (state) => state.typingByConv[conversationId] ?? EMPTY_LIST;
}
