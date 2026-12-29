'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';
import { APP_THEME_OPTIONS, usePreferencesStore } from '@/stores/preferences';

export function ThemeSync() {
  const hydrate = usePreferencesStore((s) => s.hydrate);
  const hydrated = usePreferencesStore((s) => s.hydrated);
  const appTheme = usePreferencesStore((s) => s.appTheme);
  const hasExplicitTheme = usePreferencesStore((s) => s.hasExplicitTheme);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (hasExplicitTheme) {
      root.dataset.relayTheme = appTheme;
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
    root.dataset.relayTheme = resolvedTheme === 'dark' ? 'executive-dark' : 'executive-charcoal';
  }, [hydrated, hasExplicitTheme, appTheme, resolvedTheme]);

  return null;
}
