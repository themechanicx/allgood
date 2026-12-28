'use client';

import { create } from 'zustand';

export type NavSection =
  | 'chats'
  | 'calls'
  | 'communities'
  | 'channels'
  | 'updates'
  | 'apps'
  | 'saved'
  | 'settings'
  | 'profile';

interface NavState {
  activeSection: NavSection;
  visitedChatList: boolean;
  setActiveSection: (section: NavSection) => void;
  markVisitedChatList: () => void;
}

export const useNavStore = create<NavState>((set) => ({
  activeSection: 'chats',
  visitedChatList: false,
  setActiveSection: (activeSection) => set({ activeSection }),
  markVisitedChatList: () => set({ visitedChatList: true }),
}));
