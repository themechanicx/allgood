'use client';

import { create } from 'zustand';

export type ChatFontSize = 'sm' | 'md' | 'lg';
export type ChatThemeId = 'emerald' | 'ocean' | 'rose' | 'violet' | 'slate';
export type AppThemeId =
  | 'executive-charcoal'
  | 'executive-light'
  | 'executive-dark'
  | 'olive-forest'
  | 'warm-ivory'
  | 'slate-blue'
  | 'graphite-violet'
  | 'ocean-depth'
  | 'rose-neutral'
  | 'steel-minimal';

const STORAGE_KEY = 'relay:ui-prefs';

export interface AppThemeOption {
  id: AppThemeId;
  label: string;
  description: string;
  mode: 'light' | 'dark';
  darkRail?: boolean;
  /** [surface, rail, primary, bubbleOut] */
  swatches: [string, string, string, string];
}

export const APP_THEME_OPTIONS: ReadonlyArray<AppThemeOption> = [
  {
    id: 'executive-charcoal',
    label: 'Executive Charcoal',
    description: 'Default warm ivory & charcoal',
    mode: 'light',
    swatches: ['#FAF7F2', '#FAF7F2', '#2B3240', '#2E3746'],
  },
  {
    id: 'executive-light',
    label: 'Executive Light',
    description: 'Crisp navy & pure white',
    mode: 'light',
    swatches: ['#F8FAFC', '#F8FAFC', '#1B365D', '#1E3A63'],
  },
  {
    id: 'executive-dark',
    label: 'Executive Dark',
    description: 'Midnight slate & cobalt blue',
    mode: 'dark',
    swatches: ['#0B1018', '#0D131D', '#4E86F7', '#233B62'],
  },
  {
    id: 'olive-forest',
    label: 'Olive Forest',
    description: 'Dark pine rail & sage canvas',
    mode: 'light',
    darkRail: true,
    swatches: ['#EFF2EE', '#1C261F', '#4E5D3F', '#556544'],
  },
  {
    id: 'warm-ivory',
    label: 'Warm Ivory',
    description: 'Soft cream & espresso brown',
    mode: 'light',
    swatches: ['#FBF4EA', '#F6ECDE', '#5C3B24', '#6E472B'],
  },
  {
    id: 'slate-blue',
    label: 'Slate Blue',
    description: 'Ice mist & calm steel blue',
    mode: 'light',
    swatches: ['#EDF2F8', '#E5ECF4', '#3B5578', '#48607E'],
  },
  {
    id: 'graphite-violet',
    label: 'Graphite Violet',
    description: 'Deep plum-graphite & lavender',
    mode: 'dark',
    swatches: ['#13111A', '#15121E', '#8B6CE0', '#503D6E'],
  },
  {
    id: 'ocean-depth',
    label: 'Ocean Depth',
    description: 'Deep marine navy & sky blue',
    mode: 'dark',
    swatches: ['#071D35', '#06182E', '#4F8CEB', '#1B497A'],
  },
  {
    id: 'rose-neutral',
    label: 'Rose Neutral',
    description: 'Blush cream & muted rosewood',
    mode: 'light',
    swatches: ['#FDF5F5', '#F9ECEE', '#8F4B58', '#8F4B58'],
  },
  {
    id: 'steel-minimal',
    label: 'Steel Minimal',
    description: 'Pure neutral & brushed steel',
    mode: 'light',
    swatches: ['#F5F6F8', '#EFF1F4', '#3E4856', '#3E4856'],
  },
];

export const CHAT_THEME_OPTIONS: Array<{
  id: ChatThemeId;
  label: string;
  swatch: string;
  bubbleClass: string;
}> = [
  {
    id: 'emerald',
    label: 'Theme Default',
    swatch: '#2B3240',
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
  appTheme: AppThemeId;
  hasExplicitTheme: boolean;
  chatTheme: ChatThemeId;
  perChatThemes: Record<string, ChatThemeId>;
  perChatTranslateLang: Record<string, string>;
  hydrated: boolean;
  hydrate: () => void;
  setFontSize: (fontSize: ChatFontSize) => void;
  setAppTheme: (appTheme: AppThemeId) => void;
  clearExplicitTheme: () => void;
  setChatTheme: (chatTheme: ChatThemeId) => void;
  setChatThemeForConversation: (conversationId: string, theme: ChatThemeId | null) => void;
  setChatTranslateLang: (conversationId: string, lang: string | null) => void;
}

function persist(next: {
  fontSize: ChatFontSize;
  appTheme: AppThemeId;
  hasExplicitTheme: boolean;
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
  appTheme: 'executive-charcoal',
  hasExplicitTheme: false,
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
          appTheme: AppThemeId;
          hasExplicitTheme: boolean;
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
        const validAppTheme =
          parsed.appTheme && APP_THEME_OPTIONS.some((t) => t.id === parsed.appTheme)
            ? parsed.appTheme
            : 'executive-charcoal';
        set({
          fontSize: parsed.fontSize === 'sm' || parsed.fontSize === 'lg' ? parsed.fontSize : 'md',
          appTheme: validAppTheme,
          hasExplicitTheme: Boolean(parsed.hasExplicitTheme && parsed.appTheme === validAppTheme),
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
      appTheme: get().appTheme,
      hasExplicitTheme: get().hasExplicitTheme,
      chatTheme: get().chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: get().perChatTranslateLang,
    });
  },

  setAppTheme(appTheme) {
    set({ appTheme, hasExplicitTheme: true });
    persist({
      fontSize: get().fontSize,
      appTheme,
      hasExplicitTheme: true,
      chatTheme: get().chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: get().perChatTranslateLang,
    });
  },

  clearExplicitTheme() {
    set({ hasExplicitTheme: false });
    persist({
      fontSize: get().fontSize,
      appTheme: get().appTheme,
      hasExplicitTheme: false,
      chatTheme: get().chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: get().perChatTranslateLang,
    });
  },

  setChatTheme(chatTheme) {
    set({ chatTheme });
    persist({
      fontSize: get().fontSize,
      appTheme: get().appTheme,
      hasExplicitTheme: get().hasExplicitTheme,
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
      appTheme: get().appTheme,
      hasExplicitTheme: get().hasExplicitTheme,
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
      appTheme: get().appTheme,
      hasExplicitTheme: get().hasExplicitTheme,
      chatTheme: get().chatTheme,
      perChatThemes: get().perChatThemes,
      perChatTranslateLang: nextMap,
    });
  },
}));
