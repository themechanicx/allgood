'use client';

import { create } from 'zustand';

export type ChatFontSize = 'sm' | 'md' | 'lg';
export type ChatThemeId = 'emerald' | 'ocean' | 'rose' | 'violet' | 'slate';

const STORAGE_KEY = 'relay:ui-prefs';

export const CHAT_THEME_OPTIONS: Array<{
  id: ChatThemeId;
  label: string;
  swatch: string;
  bubbleClass: string;
}> = [
  {
    id: 'emerald',
    label: 'Relay Green',
    swatch: '#075E54',
    bubbleClass: '',
  },
  {
    id: 'ocean',
    label: 'Ocean Blue',
    swatch: '#0284c7',
    bubbleClass: 'bg-sky-600 text-white dark:bg-sky-700',
  },
  {
    id: 'rose',
    label: 'Rose',
    swatch: '#e11d48',
    bubbleClass: 'bg-rose-600 text-white dark:bg-rose-700',
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: '#7c3aed',
    bubbleClass: 'bg-violet-600 text-white dark:bg-violet-700',
  },
  {
    id: 'slate',
    label: 'Slate',
    swatch: '#334155',
    bubbleClass: 'bg-slate-700 text-white dark:bg-slate-600',
  },
];

export const FONT_SIZE_CLASS: Record<ChatFontSize, string> = {
  sm: 'text-[13px] leading-snug',
  md: 'text-sm leading-relaxed',
  lg: 'text-[16px] leading-relaxed',
};

interface PreferencesState {
  fontSize: ChatFontSize;
  chatTheme: ChatThemeId;
  perChatThemes: Record<string, ChatThemeId>;
  perChatTranslateLang: Record<string, string>;
  hydrated: boolean;
  hydrate: () => void;
  setFontSize: (fontSize: ChatFontSize) => void;
  setChatTheme: (chatTheme: ChatThemeId) => void;
  setChatThemeForConversation: (conversationId: string, theme: ChatThemeId | null) => void;
  setChatTranslateLang: (conversationId: string, lang: string | null) => void;
}

function persist(next: {
  fontSize: ChatFontSize;
  chatTheme: ChatThemeId;
  perChatThemes: Record<string, ChatThemeId>;
  perChatTranslateLang: Record<string, string>;
}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors.
  }
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  fontSize: 'md',
  chatTheme: 'emerald',
  perChatThemes: {},
  perChatTranslateLang: {},
  hydrated: false,

  hydrate() {
    if (get().hydrated || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          fontSize: ChatFontSize;
          chatTheme: ChatThemeId;
          perChatThemes: Record<string, ChatThemeId>;
          perChatTranslateLang: Record<string, string>;
        }>;
        const safePerChat: Record<string, ChatThemeId> = {};
        if (parsed.perChatThemes && typeof parsed.perChatThemes === 'object') {
          for (const [k, v] of Object.entries(parsed.perChatThemes)) {
            if (CHAT_THEME_OPTIONS.some((t) => t.id === v)) {
              safePerChat[k] = v;
            }
          }
        }
        const safeTranslate: Record<string, string> = {};
        if (parsed.perChatTranslateLang && typeof parsed.perChatTranslateLang === 'object') {
          for (const [k, v] of Object.entries(parsed.perChatTranslateLang)) {
            if (typeof v === 'string' && v.trim()) safeTranslate[k] = v.trim();
          }
        }
        set({
          fontSize: parsed.fontSize === 'sm' || parsed.fontSize === 'lg' ? parsed.fontSize : 'md',
          chatTheme:
            parsed.chatTheme && CHAT_THEME_OPTIONS.some((t) => t.id === parsed.chatTheme)
              ? parsed.chatTheme
              : 'emerald',
          perChatThemes: safePerChat,
          perChatTranslateLang: safeTranslate,
          hydrated: true,
        });
        return;
      }
    } catch {
      // Ignore invalid JSON.
    }
    set({ hydrated: true });
  },

  setFontSize(fontSize) {
    set({ fontSize });
    persist({
      fontSize,
      chatTheme: get().chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: get().perChatTranslateLang,
    });
  },

  setChatTheme(chatTheme) {
    set({ chatTheme });
    persist({
      fontSize: get().fontSize,
      chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: get().perChatTranslateLang,
    });
  },

  setChatThemeForConversation(conversationId, theme) {
    const nextMap = { ...get().perChatThemes };
    if (theme) nextMap[conversationId] = theme;
    else delete nextMap[conversationId];
    set({ perChatThemes: nextMap });
    persist({
      fontSize: get().fontSize,
      chatTheme: get().chatTheme,
      perChatThemes: nextMap,
      perChatTranslateLang: get().perChatTranslateLang,
    });
  },

  setChatTranslateLang(conversationId, lang) {
    const nextMap = { ...get().perChatTranslateLang };
    if (lang && lang !== 'off') nextMap[conversationId] = lang;
    else delete nextMap[conversationId];
    set({ perChatTranslateLang: nextMap });
    persist({
      fontSize: get().fontSize,
      chatTheme: get().chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: nextMap,
    });
  },
}));
