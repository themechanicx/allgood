'use client';

import { create } from 'zustand';

export type WallpaperId =
  | 'default'
  | 'sage'
  | 'ocean'
  | 'sand'
  | 'grid'
  | 'minimal'
  | 'midnight'
  | 'starlight';

export const WALLPAPER_OPTIONS: Array<{
  id: WallpaperId;
  label: string;
  swatchClass: string;
  canvasClass: string;
}> = [
  { id: 'default', label: 'allgood? Classic', swatchClass: 'relay-wp-default', canvasClass: 'relay-wp-default' },
  { id: 'sage', label: 'Mint Sage', swatchClass: 'relay-wp-sage', canvasClass: 'relay-wp-sage' },
  { id: 'ocean', label: 'Calm Ocean', swatchClass: 'relay-wp-ocean', canvasClass: 'relay-wp-ocean' },
  { id: 'sand', label: 'Warm Sand', swatchClass: 'relay-wp-sand', canvasClass: 'relay-wp-sand' },
  { id: 'grid', label: 'Notebook Grid', swatchClass: 'relay-wp-grid', canvasClass: 'relay-wp-grid' },
  { id: 'minimal', label: 'Clean Plain', swatchClass: 'relay-wp-minimal', canvasClass: 'relay-wp-minimal' },
  { id: 'midnight', label: 'Emerald Night', swatchClass: 'relay-wp-midnight', canvasClass: 'relay-wp-midnight' },
  { id: 'starlight', label: 'Starlight Dots', swatchClass: 'relay-wp-starlight', canvasClass: 'relay-wp-starlight' },
];

const GLOBAL_KEY = 'relay_wallpaper_global';
const PER_CONV_KEY = 'relay_wallpaper_by_conv';

function readGlobal(): WallpaperId {
  if (typeof window === 'undefined') return 'default';
  try {
    const val = window.localStorage.getItem(GLOBAL_KEY) as WallpaperId | null;
    return WALLPAPER_OPTIONS.some((o) => o.id === val) ? val! : 'default';
  } catch {
    return 'default';
  }
}

function readByConv(): Record<string, WallpaperId> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PER_CONV_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, WallpaperId>;
  } catch {
    return {};
  }
}

interface WallpaperStoreState {
  globalWallpaper: WallpaperId;
  byConv: Record<string, WallpaperId>;
  hydrated: boolean;
  hydrate: () => void;
  setGlobalWallpaper: (id: WallpaperId) => void;
  setConversationWallpaper: (conversationId: string, id: WallpaperId | null) => void;
  resolveClass: (conversationId: string) => string;
}

export const useWallpaperStore = create<WallpaperStoreState>((set, get) => ({
  globalWallpaper: 'default',
  byConv: {},
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    set({ globalWallpaper: readGlobal(), byConv: readByConv(), hydrated: true });
  },
  setGlobalWallpaper: (id) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(GLOBAL_KEY, id);
      } catch {
        // Ignore quota errors.
      }
    }
    set({ globalWallpaper: id });
  },
  setConversationWallpaper: (conversationId, id) => {
    const next = { ...get().byConv };
    if (id === null) delete next[conversationId];
    else next[conversationId] = id;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(PER_CONV_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors.
      }
    }
    set({ byConv: next });
  },
  resolveClass: (conversationId) => {
    const state = get();
    const chosen = state.byConv[conversationId] ?? state.globalWallpaper;
    return WALLPAPER_OPTIONS.find((o) => o.id === chosen)?.canvasClass ?? 'relay-wp-default';
  },
}));
