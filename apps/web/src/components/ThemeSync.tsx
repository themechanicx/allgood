'use client';

import { useEffect } from 'react';
import { APP_THEME_OPTIONS, usePreferencesStore } from '@/stores/preferences';

export function ThemeSync() {
  const hydrate = usePreferencesStore((s) => s.hydrate);
  const hydrated = usePreferencesStore((s) => s.hydrated);
  const appTheme = usePreferencesStore((s) => s.appTheme);
  const hasExplicitTheme = usePreferencesStore((s) => s.hasExplicitTheme);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (hasExplicitTheme) {
      if (root.dataset.relayTheme !== appTheme) {
        root.dataset.relayTheme = appTheme;
      }
      const meta = APP_THEME_OPTIONS.find((t) => t.id === appTheme);
      if (meta?.mode === 'dark') {
        root.classList.add('dark');
        root.classList.remove('light');
      } else if (meta?.mode === 'light') {
        root.classList.remove('dark');
        root.classList.add('light');
      }
      return;
    }
    // :root and .dark in globals.css already define the default executive palettes;
    // avoid mutating data-relay-theme on fresh loads so we skip a redundant full-document style recalc.
    if (root.dataset.relayTheme) {
      delete root.dataset.relayTheme;
    }
  }, [hydrated, hasExplicitTheme, appTheme]);

  return null;
}
