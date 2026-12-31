'use client';

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ActiveCallDTO, CallLinkDTO, ConversationDTO } from '@chat/shared';
import Link from 'next/link';
import { Bell, ShieldAlert, WifiOff, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import {
  getPushState,
  subscribeWebPush,
  syncNativeBackgroundStream,
  syncNativeFcmToken,
  syncPushSubscriptionIfGranted,
} from '@/lib/push';
import { cn } from '@/lib/utils';
import { DemoBanner } from '@/features/demo/DemoBanner';
import { NativeUpdateBanner } from '@/components/NativeUpdateBanner';
import { CallOverlay } from '@/features/calls/CallOverlay';
import { IncomingCallModal } from '@/features/calls/IncomingCallModal';
import { useCallStore } from '@/features/calls/useCallStore';
import { callManager } from '@/features/calls/webrtc';
import { ensureDeviceKeyRegistered } from '@/features/e2ee/e2eeStore';
import { useAuth } from '@/stores/auth';
import { useNavStore } from '@/stores/nav';
import { ConversationList } from './ConversationList';
import { DesktopNavRail } from './DesktopNavRail';
import { ShareTargetDialog } from './ShareTargetDialog';
import { useRealtime } from './useRealtime';

interface ChatShellProps {
  children: ReactNode;
}

function CallDeepLinkWatcher({ meId, pathname }: { meId: string; pathname: string | null }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const handledCallParamRef = useRef<string | null>(null);

  useEffect(() => {
    const incomingCallId = searchParams?.get('incomingCall');
    if (!incomingCallId || !meId) return;
    const autoAnswer = searchParams?.get('autoAnswer') === '1';
    const marker = `${incomingCallId}:${autoAnswer ? '1' : '0'}`;
    if (handledCallParamRef.current === marker) return;
    handledCallParamRef.current = marker;
    if (typeof window !== 'undefined') {
      window.RelayNative?.dismissIncomingCall?.(incomingCallId);
    }
    if (useCallStore.getState().activeCall?.callId === incomingCallId) {
      router.replace(pathname || '/chat');
      return;
    }

    void apiFetch<{ calls: ActiveCallDTO[] }>('/api/calls/incoming')
      .then((res) => {
        const match = res.calls.find((c) => c.callId === incomingCallId);
        if (match) {
          if (autoAnswer) {
            if (useCallStore.getState().activeCall) {
              toast.info('Already in a call — end it before answering another');
            } else {
              void callManager.acceptCall(match);
            }
          } else {
            useCallStore.getState().setIncomingCall(match);
          }
        } else {
          toast.info('This call has already ended');
        }
      })
      .catch(() => undefined)
      .finally(() => {
        router.replace(pathname || '/chat');
      });
  }, [searchParams, meId, pathname, router]);

  useEffect(() => {
    const addUserId = searchParams?.get('addUser');
    if (!addUserId || !meId || addUserId === meId) return;
    const marker = `addUser:${addUserId}`;
    if (handledCallParamRef.current === marker) return;
    handledCallParamRef.current = marker;

    void apiFetch<ConversationDTO>('/api/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({ userId: addUserId }),
    })
      .then((conv) => {
        router.replace(`/chat/${conv.id}`);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Could not open contact chat');
        router.replace(pathname || '/chat');
      });
  }, [searchParams, meId, pathname, router]);

  useEffect(() => {
    const joinCallCode = searchParams?.get('joinCall');
    if (!joinCallCode || !meId) return;
    const marker = `joinCall:${joinCallCode}`;
    if (handledCallParamRef.current === marker) return;
    handledCallParamRef.current = marker;

    void apiFetch<CallLinkDTO>(`/api/calls/links/${encodeURIComponent(joinCallCode)}`)
      .then((link) => {
        if (link.conversationId) {
          router.replace(`/chat/${link.conversationId}`);
          void callManager.startCall(link.conversationId, link.kind);
        }
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Call link invalid or expired');
        router.replace(pathname || '/chat');
      });
  }, [searchParams, meId, pathname, router]);

  return null;
}

export function ChatShell({ children }: ChatShellProps) {
  useRealtime();
  const router = useRouter();
  const pathname = usePathname();
  const meId = useAuth((s) => s.user?.id ?? '');
  const isDemo = useAuth((s) => Boolean(s.user?.isDemo));
  const activeSection = useNavStore((s) => s.activeSection);
  const markVisitedChatList = useNavStore((s) => s.markVisitedChatList);
  const [offline, setOffline] = useState(false);
  const [showPushPrompt, setShowPushPrompt] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [breachNotice, setBreachNotice] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<{ breachNotice?: string | null }>('/api/dpdp/policy', {
      skipAuthRefresh: true,
    })
      .then((res) => {
        if (typeof res?.breachNotice === 'string' && res.breachNotice.trim()) {
          setBreachNotice(res.breachNotice.trim());
        }
      })
      .catch(() => undefined);
  }, []);

  const lastBackPressRef = useRef(0);
  const pushedRootSentinelRef = useRef(false);
  const pushedSectionRef = useRef<string | null>(null);

  useEffect(() => {
    if (meId) {
      void ensureDeviceKeyRegistered(meId).catch(() => undefined);
    }
    if (meId && !isDemo) {
      void syncNativeFcmToken();
      void syncNativeBackgroundStream();
      void syncPushSubscriptionIfGranted().then((status) => {
        if (status === 'disabled') {
          const dismissed =
            typeof window !== 'undefined' &&
            window.sessionStorage.getItem('relay_push_banner_dismissed') === '1';
          if (!dismissed) {
            void getPushState().then((st) => {
              if (st === 'disabled') setShowPushPrompt(true);
            });
          }
        }
      });
    }
  }, [meId, isDemo]);

  // Listen for SW notification clicks so open SPAs route cleanly without reloading/dropping calls.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (ev: MessageEvent) => {
      const msg = ev.data as { type?: string; url?: string } | null;
      if (
        msg?.type === 'RELAY_NAVIGATE' &&
        typeof msg.url === 'string' &&
        msg.url.startsWith('/') &&
        !/^\/[/\\]/.test(msg.url)
      ) {
        router.push(msg.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [router]);

  const handleEnablePush = async () => {
    setEnablingPush(true);
    try {
      const next = await subscribeWebPush();
      if (next === 'enabled') {
        setShowPushPrompt(false);
        toast.success('Call & message alerts enabled');
      } else if (next === 'denied') {
        setShowPushPrompt(false);
        toast.error('Notifications blocked — allow them in browser settings');
      } else {
        toast.error('Push notifications unavailable in this browser');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not enable notifications');
    } finally {
      setEnablingPush(false);
    }
  };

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

      // On /chat home screen (Chats tab), require double Back press within 2s to exit allgood?.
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
        toast.info('Press back again to exit allgood?');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [hasActiveConversation, pathname, router]);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <Suspense fallback={null}>
        <CallDeepLinkWatcher meId={meId} pathname={pathname} />
        <ShareTargetDialog />
      </Suspense>
      <DemoBanner />
      {breachNotice ? (
        <div
          role="alert"
          aria-label="Security incident notice"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-950 dark:text-rose-100"
        >
          <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{breachNotice}</span>
          <Link href="/privacy" className="shrink-0 underline hover:opacity-80">
            Details
          </Link>
          <Link href="/status" className="shrink-0 underline hover:opacity-80">
            Status
          </Link>
        </div>
      ) : null}
      <NativeUpdateBanner />
      {showPushPrompt && !offline ? (
        <div
          role="region"
          aria-label="Enable call notifications"
          className="flex shrink-0 items-center justify-center gap-2.5 border-b border-[#25D366]/30 bg-[#E8F5EC] px-3 py-1.5 text-xs text-[#075E54] dark:bg-[#14332a] dark:text-[#b7f7cc]"
        >
          <Bell className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-medium">
            Turn on call &amp; message alerts when allgood? is closed
          </span>
          <button
            type="button"
            disabled={enablingPush}
            onClick={() => void handleEnablePush()}
            className="shrink-0 rounded-full bg-[#075E54] px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[#054c44] dark:bg-[#25D366] dark:text-[#04241a]"
          >
            {enablingPush ? 'Enabling…' : 'Enable'}
          </button>
          <button
            type="button"
            aria-label="Dismiss notification prompt"
            onClick={() => {
              setShowPushPrompt(false);
              window.sessionStorage.setItem('relay_push_banner_dismissed', '1');
            }}
            className="rounded-full p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}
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
