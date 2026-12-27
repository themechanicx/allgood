'use client';

import { useEffect, useState } from 'react';
import type { PublicUser } from '@chat/shared';
import { apiFetch } from '@/lib/api';

const DEBOUNCE_MS = 250;

export function useUserSearch(query: string, enabled: boolean) {
  const [results, setResults] = useState<PublicUser[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!enabled || !trimmed) {
      setResults([]);
      setIsSearching(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    setError(null);

    const timer = setTimeout(() => {
      void apiFetch<PublicUser[]>(`/api/users/search?q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
      })
        .then((users) => {
          if (controller.signal.aborted) return;
          setResults(users);
          setIsSearching(false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setResults([]);
          setError(err instanceof Error ? err.message : 'Search failed');
          setIsSearching(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, query]);

  return { results, isSearching, error };
}
