'use client';

import { useEffect, useRef } from 'react';
import { useCallStore } from '@/features/calls/useCallStore';

const CHECK_THROTTLE_MS = 30_000;
const RELOAD_GUARD_KEY = 'relay_reloaded_build';

export function PwaUpdateWatcher() {
  const pendingReloadBuildRef = useRef<string | null>(null);
  const lastCheckAtRef = useRef(0);
  const activeCall = useCallStore((s) => s.activeCall);
  const incomingCall = useCallStore((s) => s.incomingCall);

  const performSafeReload = (targetBuildId: string) => {
    try {
      if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === targetBuildId) {
        return;
      }
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, targetBuildId);
    } catch {
      // Ignore storage failures in restricted browsing modes.
    }
    window.location.reload();
  };

  useEffect(() => {
    if (!activeCall && !incomingCall && pendingReloadBuildRef.current) {
      const target = pendingReloadBuildRef.current;
      pendingReloadBuildRef.current = null;
      performSafeReload(target);
    }
  }, [activeCall, incomingCall]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Never run SW/update logic inside opaque-origin sandboxed Mini App iframes.
    try {
      if (window.origin === 'null' || window.self !== window.top) return;
    } catch {
      return;
    }
    const localBuildId = process.env.NEXT_PUBLIC_BUILD_ID ?? '';
    if (!localBuildId || localBuildId.startsWith('local-')) return;

    let hadControllerAtMount = false;
    try {
      hadControllerAtMount = Boolean('serviceWorker' in navigator && navigator.serviceWorker.controller);
    } catch {
      hadControllerAtMount = false;
    }

    const checkForUpdates = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < CHECK_THROTTLE_MS) return;
      lastCheckAtRef.current = now;

      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration('/sw.js');
          if (reg) {
            void reg.update().catch(() => undefined);
          }
        } catch {
          // Ignore registration errors on unsupported environments.
        }
      }

      try {
        const res = await fetch(`/web-version?t=${now}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: unknown };
        const remoteBuildId = typeof data.buildId === 'string' ? data.buildId : '';
        if (!remoteBuildId || remoteBuildId === 'dev' || remoteBuildId === localBuildId) return;

        try {
          if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === remoteBuildId) return;
        } catch {
          // Proceed safely.
        }

        const callState = useCallStore.getState();
        if (callState.activeCall || callState.incomingCall) {
          pendingReloadBuildRef.current = remoteBuildId;
          return;
        }
        performSafeReload(remoteBuildId);
      } catch {
        // Offline or transient network failure; retry on next focus/online event.
      }
    };

    const initialTimer = window.setTimeout(() => {
      void checkForUpdates(true);
    }, 15_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(false);
      }
    };
    const onFocus = () => void checkForUpdates(false);
    const onOnline = () => void checkForUpdates(true);
    const onControllerChange = () => {
      if (!hadControllerAtMount) return;
      const callState = useCallStore.getState();
      if (callState.activeCall || callState.incomingCall) {
        pendingReloadBuildRef.current = `sw-${Date.now()}`;
        return;
      }
      void checkForUpdates(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      }
    } catch {
      // Ignore restricted contexts.
    }

    return () => {
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      try {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
        }
      } catch {
        // Ignore restricted contexts.
      }
    };
  }, []);

  return null;
}
