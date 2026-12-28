'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DemoBanner } from '@/features/demo/DemoBanner';
import { CallOverlay } from '@/features/calls/CallOverlay';
import { IncomingCallModal } from '@/features/calls/IncomingCallModal';
import { ensureDeviceKeyRegistered } from '@/features/e2ee/e2eeStore';
import { useAuth } from '@/stores/auth';
import { ConversationList } from './ConversationList';
import { DesktopNavRail } from './DesktopNavRail';
import { useRealtime } from './useRealtime';

interface ChatShellProps {
  children: ReactNode;
}

export function ChatShell({ children }: ChatShellProps) {
  useRealtime();
  const meId = useAuth((s) => s.user?.id ?? '');
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (meId) {
      void ensureDeviceKeyRegistered(meId).catch(() => undefined);
    }
  }, [meId]);

  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  const params = useParams<{ id?: string | string[] }>();
  const hasActiveConversation = typeof params?.id === 'string' && params.id.length > 0;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <DemoBanner />
      {offline ? (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
        >
          <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Offline — queued messages will sync automatically when you reconnect</span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Column 1: Desktop Navigation Rail (Image 2) */}
        <DesktopNavRail />

        {/* Column 2: Active Section Panel (Chats / Calls / Communities / Channels / Updates / Apps / Saved / Settings / Profile) */}
        <aside
          className={cn(
            'min-h-0 w-full shrink-0 flex-col border-r border-border bg-card md:flex md:w-[300px] lg:w-[340px]',
            hasActiveConversation ? 'hidden' : 'flex',
          )}
        >
          <ConversationList />
        </aside>

        {/* Column 3: Active Conversation Canvas */}
        <main
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col bg-background md:flex',
            hasActiveConversation ? 'flex' : 'hidden',
          )}
        >
          {children}
        </main>
      </div>

      <IncomingCallModal />
      <CallOverlay />
    </div>
  );
}
