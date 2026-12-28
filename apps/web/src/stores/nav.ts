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
  setActiveSection: (section: NavSection) => void;
}

export const useNavStore = create<NavState>((set) => ({
  activeSection: 'chats',
  setActiveSection: (activeSection) => set({ activeSection }),
}));
