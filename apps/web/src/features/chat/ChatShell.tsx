'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { DemoBanner } from '@/features/demo/DemoBanner';
import { CallOverlay } from '@/features/calls/CallOverlay';
import { IncomingCallModal } from '@/features/calls/IncomingCallModal';
import { ensureDeviceKeyRegistered } from '@/features/e2ee/e2eeStore';
import { useAuth } from '@/stores/auth';
import { useNavStore } from '@/stores/nav';
import { ConversationList } from './ConversationList';
import { DesktopNavRail } from './DesktopNavRail';
import { useRealtime } from './useRealtime';

interface ChatShellProps {
  children: ReactNode;
}

export function ChatShell({ children }: ChatShellProps) {
  useRealtime();
  const router = useRouter();
  const pathname = usePathname();
  const meId = useAuth((s) => s.user?.id ?? '');
  const activeSection = useNavStore((s) => s.activeSection);
  const markVisitedChatList = useNavStore((s) => s.markVisitedChatList);
  const [offline, setOffline] = useState(false);

  const lastBackPressRef = useRef(0);
  const pushedRootSentinelRef = useRef(false);
  const pushedSectionRef = useRef<string | null>(null);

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

  // Track when user has visited the conversation list so Back uses router.back() cleanly.
  useEffect(() => {
    if (!hasActiveConversation && pathname === '/chat') {
      markVisitedChatList();
    }
  }, [hasActiveConversation, pathname, markVisitedChatList]);

  // Push a history entry when switching away from Chats on /chat so hardware Back returns to Chats instead of exiting PWA.
  useEffect(() => {
    if (typeof window === 'undefined' || hasActiveConversation || pathname !== '/chat') return;
    if (activeSection !== 'chats') {
      if (pushedSectionRef.current !== activeSection) {
        window.history.pushState({ ...(window.history.state ?? {}), relaySection: activeSection }, '');
        pushedSectionRef.current = activeSection;
      }
    } else {
      pushedSectionRef.current = null;
    }
  }, [activeSection, hasActiveConversation, pathname]);

  // Double-back-to-exit sentinel on /chat root + popstate guard for deep-linked /chat/[id] & non-chat sections.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!hasActiveConversation && pathname === '/chat' && !pushedRootSentinelRef.current) {
      if (window.history.state?.relayRoot !== true) {
        window.history.pushState({ ...(window.history.state ?? {}), relayRoot: true }, '');
      }
      pushedRootSentinelRef.current = true;
    }

    const onPopState = (ev: PopStateEvent) => {
      const currentNav = useNavStore.getState();
      if (window.location.pathname === '/chat' && currentNav.activeSection !== 'chats') {
        const nextSection = (ev.state as { relaySection?: string } | null)?.relaySection;
        if (!nextSection) {
          currentNav.setActiveSection('chats');
          pushedSectionRef.current = null;
        }
        return;
      }

      // Deep-linked directly into /chat/[id] (e.g., from push notification): route back to /chat instead of exiting.
      if (
        hasActiveConversation &&
        !currentNav.visitedChatList &&
        window.location.pathname !== '/chat' &&
        !window.location.pathname.startsWith('/chat/')
      ) {
        router.replace('/chat');
        return;
      }

      // On /chat home screen (Chats tab), require double Back press within 2s to exit Relay.
      if (
        !hasActiveConversation &&
        window.location.pathname === '/chat' &&
        currentNav.activeSection === 'chats'
      ) {
        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          return;
        }
        lastBackPressRef.current = now;
        window.history.pushState({ ...(window.history.state ?? {}), relayRoot: true }, '');
        toast.info('Press back again to exit Relay');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [hasActiveConversation, pathname, router]);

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
