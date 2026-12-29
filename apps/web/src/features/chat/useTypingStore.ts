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
  modesByKey: Record<string, 'typing' | 'recording'>;
  setTyping: (
    conversationId: string,
    userId: string,
    isTyping: boolean,
    mode?: 'typing' | 'recording',
  ) => void;
  clearConversation: (conversationId: string) => void;
  clearAll: () => void;
}

export const useTypingStore = create<TypingState>((set) => ({
  typingByConv: {},
  modesByKey: {},

  setTyping(conversationId, userId, isTyping, mode = 'typing') {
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
          const nextModes = { ...state.modesByKey };
          delete nextModes[key];
          if (!list || !list.includes(userId)) return { ...state, modesByKey: nextModes };
          const next = list.filter((id) => id !== userId);
          if (next.length === 0) {
            const copy = { ...state.typingByConv };
            delete copy[conversationId];
            return { typingByConv: copy, modesByKey: nextModes };
          }
          return {
            typingByConv: {
              ...state.typingByConv,
              [conversationId]: next,
            },
            modesByKey: nextModes,
          };
        });
      }, TYPING_AUTO_CLEAR_MS);
      timerMap.set(key, timer);

      set((state) => {
        const current = state.typingByConv[conversationId] ?? EMPTY_LIST;
        const nextModes = { ...state.modesByKey, [key]: mode };
        if (current.includes(userId) && state.modesByKey[key] === mode) return state;
        return {
          typingByConv: current.includes(userId)
            ? state.typingByConv
            : {
                ...state.typingByConv,
                [conversationId]: [...current, userId],
              },
          modesByKey: nextModes,
        };
      });
      return;
    }

    set((state) => {
      const current = state.typingByConv[conversationId];
      const nextModes = { ...state.modesByKey };
      delete nextModes[key];
      if (!current || !current.includes(userId)) return { ...state, modesByKey: nextModes };
      const next = current.filter((id) => id !== userId);
      if (next.length === 0) {
        const copy = { ...state.typingByConv };
        delete copy[conversationId];
        return { typingByConv: copy, modesByKey: nextModes };
      }
      return {
        typingByConv: {
          ...state.typingByConv,
          [conversationId]: next,
        },
        modesByKey: nextModes,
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
      const nextModes = { ...state.modesByKey };
      for (const k of Object.keys(nextModes)) {
        if (k.startsWith(prefix)) delete nextModes[k];
      }
      return { typingByConv: copy, modesByKey: nextModes };
    });
  },

  clearAll() {
    for (const timer of timerMap.values()) {
      clearTimeout(timer);
    }
    timerMap.clear();
    set({ typingByConv: {}, modesByKey: {} });
  },
}));

export function selectTypingUsers(conversationId: string): (state: TypingState) => string[] {
  return (state) => state.typingByConv[conversationId] ?? EMPTY_LIST;
}
