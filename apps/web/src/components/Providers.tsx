'use client';

import { useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeSync } from '@/components/ThemeSync';

const Toaster = dynamic(() => import('sonner').then((m) => m.Toaster), { ssr: false });
const ServerWaking = dynamic(
  () => import('@/components/ServerWaking').then((m) => m.ServerWaking),
  { ssr: false },
);
const PwaUpdateWatcher = dynamic(
  () => import('@/components/PwaUpdateWatcher').then((m) => m.PwaUpdateWatcher),
  { ssr: false },
);

const PUBLIC_STATIC_PATHS = new Set(['/', '/download', '/privacy', '/terms', '/status']);

interface ProvidersProps {
  children: ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  const pathname = usePathname();
  const isStaticPage = pathname !== null && PUBLIC_STATIC_PATHS.has(pathname);
  const [interactiveReady, setInteractiveReady] = useState(!isStaticPage);
  const [pwaWatcherReady, setPwaWatcherReady] = useState(false);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  useEffect(() => {
    if (!isStaticPage) {
      setInteractiveReady(true);
      return;
    }
    const enable = () => setInteractiveReady(true);
    const timer = window.setTimeout(enable, 8_000);
    window.addEventListener('pointerdown', enable, { once: true, passive: true });
    window.addEventListener('keydown', enable, { once: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', enable);
      window.removeEventListener('keydown', enable);
    };
  }, [isStaticPage]);

  useEffect(() => {
    // PwaUpdateWatcher waits 15s before its first network check; load its chunk lazily after idle.
    const timer = window.setTimeout(() => setPwaWatcherReady(true), 8_000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={300}>
          <ThemeSync />
          {children}
          {interactiveReady ? (
            <>
              <ServerWaking />
              <Toaster position="top-center" richColors closeButton />
            </>
          ) : null}
          {pwaWatcherReady ? <PwaUpdateWatcher /> : null}
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
