'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Loader2 } from 'lucide-react';

const SLOW_THRESHOLD_MS = 3000;
const INTERACTIVE_ROUTE_PREFIXES = [
  '/chat',
  '/login',
  '/signup',
  '/room',
  '/demo',
  '/channels',
  '/communities',
  '/auth',
];

function shouldProbeBackend(pathname: string | null): boolean {
  if (!pathname) return false;
  return INTERACTIVE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function ServerWaking() {
  const pathname = usePathname();
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    if (!shouldProbeBackend(pathname)) {
      setWaking(false);
      return;
    }

    let active = true;
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      if (active) {
        setWaking(true);
      }
    }, SLOW_THRESHOLD_MS);

    fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(() => {
        if (!active) return;
        window.clearTimeout(timer);
        setWaking(false);
      })
      .catch(() => {
        if (!active) return;
        window.clearTimeout(timer);
        setWaking(false);
      });

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [pathname]);

  if (!waking) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-card-foreground shadow-md"
    >
      <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
      <span>Waking up the server (free hosting, ~30–50 s)…</span>
    </div>
  );
}
