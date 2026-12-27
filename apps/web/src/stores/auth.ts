'use client';

import type { PublicUser } from '@chat/shared';
import { create } from 'zustand';
import { requestRefreshToken } from '@/lib/refresh';

export const DEMO_TAB_SESSION_KEY = 'relay:demo-tab-session';
export const DEMO_FRIEND_URL_KEY = 'relay:demo-friend-url';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface StoredDemoTabSession {
  user: PublicUser;
  accessToken: string;
}

export interface SetSessionInput {
  user: PublicUser;
  accessToken: string;
  tabScopedDemo?: boolean;
  friendLoginUrl?: string | null;
}

export interface AuthState {
  user: PublicUser | null;
  accessToken: string | null;
  status: AuthStatus;
  tabScopedDemo: boolean;
  friendLoginUrl: string | null;
  sessionVersion: number;
  setSession: (input: SetSessionInput) => void;
  setAccessToken: (token: string) => void;
  setAccessTokenIfVersion: (expectedVersion: number, token: string) => boolean;
  setFriendLoginUrl: (url: string | null) => void;
  clear: () => void;
  clearIfVersion: (expectedVersion: number) => boolean;
  bootstrap: () => Promise<void>;
}

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function readStorage(key: string): string | null {
  const storage = getSessionStorage();
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function removeStorage(key: string): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

function readDemoTabSession(): StoredDemoTabSession | null {
  const raw = readStorage(DEMO_TAB_SESSION_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'accessToken' in parsed &&
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      'user' in parsed &&
      typeof parsed.user === 'object' &&
      parsed.user !== null &&
      'id' in parsed.user &&
      typeof parsed.user.id === 'string'
    ) {
      return parsed as StoredDemoTabSession;
    }
  } catch {
    // Corrupt session payload; fall through and clear it.
  }
  removeStorage(DEMO_TAB_SESSION_KEY);
  return null;
}

let bootstrapPromise: Promise<void> | null = null;

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  status: 'loading',
  tabScopedDemo: false,
  friendLoginUrl: null,
  sessionVersion: 0,

  setSession({ user, accessToken, tabScopedDemo = false, friendLoginUrl }) {
    const prev = get();
    const nextVersion = prev.sessionVersion + 1;

    let nextFriendLoginUrl: string | null;
    if (friendLoginUrl !== undefined) {
      nextFriendLoginUrl = friendLoginUrl;
    } else if (tabScopedDemo || !user.isDemo) {
      nextFriendLoginUrl = null;
    } else {
      nextFriendLoginUrl = prev.friendLoginUrl;
    }

    if (tabScopedDemo) {
      writeStorage(DEMO_TAB_SESSION_KEY, JSON.stringify({ user, accessToken }));
      removeStorage(DEMO_FRIEND_URL_KEY);
      nextFriendLoginUrl = null;
    } else {
      removeStorage(DEMO_TAB_SESSION_KEY);
      if (nextFriendLoginUrl) {
        writeStorage(DEMO_FRIEND_URL_KEY, nextFriendLoginUrl);
      } else {
        removeStorage(DEMO_FRIEND_URL_KEY);
      }
    }

    set({
      user,
      accessToken,
      status: 'authenticated',
      tabScopedDemo,
      friendLoginUrl: nextFriendLoginUrl,
      sessionVersion: nextVersion,
    });
  },

  setAccessToken(token) {
    const state = get();
    if (state.tabScopedDemo && state.user) {
      writeStorage(
        DEMO_TAB_SESSION_KEY,
        JSON.stringify({ user: state.user, accessToken: token }),
      );
    }
    set({ accessToken: token });
  },

  setAccessTokenIfVersion(expectedVersion, token) {
    const state = get();
    if (state.sessionVersion !== expectedVersion) {
      return false;
    }
    if (state.tabScopedDemo && state.user) {
      writeStorage(
        DEMO_TAB_SESSION_KEY,
        JSON.stringify({ user: state.user, accessToken: token }),
      );
    }
    set({ accessToken: token });
    return true;
  },

  setFriendLoginUrl(url) {
    if (url) {
      writeStorage(DEMO_FRIEND_URL_KEY, url);
    } else {
      removeStorage(DEMO_FRIEND_URL_KEY);
    }
    set({ friendLoginUrl: url });
  },

  clear() {
    removeStorage(DEMO_TAB_SESSION_KEY);
    removeStorage(DEMO_FRIEND_URL_KEY);
    set((state) => ({
      user: null,
      accessToken: null,
      status: 'unauthenticated',
      tabScopedDemo: false,
      friendLoginUrl: null,
      sessionVersion: state.sessionVersion + 1,
    }));
  },

  clearIfVersion(expectedVersion) {
    if (get().sessionVersion !== expectedVersion) {
      return false;
    }
    removeStorage(DEMO_TAB_SESSION_KEY);
    removeStorage(DEMO_FRIEND_URL_KEY);
    set((state) => ({
      user: null,
      accessToken: null,
      status: 'unauthenticated',
      tabScopedDemo: false,
      friendLoginUrl: null,
      sessionVersion: state.sessionVersion + 1,
    }));
    return true;
  },

  async bootstrap() {
    const current = get();
    if (current.status === 'authenticated' && current.user && current.accessToken) {
      return;
    }
    if (bootstrapPromise) {
      return bootstrapPromise;
    }

    const versionAtStart = current.sessionVersion;
    const run = async (): Promise<void> => {
      const demoTab = readDemoTabSession();
      if (demoTab) {
        try {
          const meRes = await fetch('/api/auth/me', {
            method: 'GET',
            credentials: 'include',
            headers: {
              Authorization: `Bearer ${demoTab.accessToken}`,
            },
          });
          if (get().sessionVersion !== versionAtStart) {
            return;
          }
          if (meRes.ok) {
            const data = (await meRes.json()) as { user: PublicUser };
            if (get().sessionVersion !== versionAtStart) {
              return;
            }
            writeStorage(
              DEMO_TAB_SESSION_KEY,
              JSON.stringify({ user: data.user, accessToken: demoTab.accessToken }),
            );
            set({
              user: data.user,
              accessToken: demoTab.accessToken,
              status: 'authenticated',
              tabScopedDemo: true,
              friendLoginUrl: null,
            });
            return;
          }
        } catch {
          // Do not fall back to /api/auth/refresh — that would hijack Tab A's cookie.
        }
        if (get().sessionVersion !== versionAtStart) {
          return;
        }
        removeStorage(DEMO_TAB_SESSION_KEY);
        set({
          user: null,
          accessToken: null,
          status: 'unauthenticated',
          tabScopedDemo: false,
          friendLoginUrl: null,
        });
        return;
      }

      try {
        const accessToken = await requestRefreshToken();
        if (get().sessionVersion !== versionAtStart) {
          return;
        }

        const meRes = await fetch('/api/auth/me', {
          method: 'GET',
          credentials: 'include',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });
        if (get().sessionVersion !== versionAtStart) {
          return;
        }
        if (!meRes.ok) {
          removeStorage(DEMO_FRIEND_URL_KEY);
          set({
            user: null,
            accessToken: null,
            status: 'unauthenticated',
            tabScopedDemo: false,
            friendLoginUrl: null,
          });
          return;
        }

        const meData = (await meRes.json()) as { user: PublicUser };
        if (get().sessionVersion !== versionAtStart) {
          return;
        }
        let friendLoginUrl: string | null = null;
        if (meData.user.isDemo) {
          friendLoginUrl = readStorage(DEMO_FRIEND_URL_KEY);
        } else {
          removeStorage(DEMO_FRIEND_URL_KEY);
        }

        set({
          user: meData.user,
          accessToken,
          status: 'authenticated',
          tabScopedDemo: false,
          friendLoginUrl,
        });
      } catch {
        if (get().sessionVersion !== versionAtStart) {
          return;
        }
        removeStorage(DEMO_FRIEND_URL_KEY);
        set({
          user: null,
          accessToken: null,
          status: 'unauthenticated',
          tabScopedDemo: false,
          friendLoginUrl: null,
        });
      }
    };

    bootstrapPromise = run().finally(() => {
      bootstrapPromise = null;
    });
    return bootstrapPromise;
  },
}));
