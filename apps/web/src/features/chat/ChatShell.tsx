'use client';

import type { ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { DemoBanner } from '@/features/demo/DemoBanner';
import { CallOverlay } from '@/features/calls/CallOverlay';
import { IncomingCallModal } from '@/features/calls/IncomingCallModal';
import { ConversationList } from './ConversationList';
import { useRealtime } from './useRealtime';

interface ChatShellProps {
  children: ReactNode;
}

export function ChatShell({ children }: ChatShellProps) {
  useRealtime();

  const params = useParams<{ id?: string | string[] }>();
  const hasActiveConversation = typeof params?.id === 'string' && params.id.length > 0;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <DemoBanner />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className={cn(
            'min-h-0 w-full shrink-0 flex-col border-r border-border bg-card md:flex md:w-[280px] lg:w-[340px]',
            hasActiveConversation ? 'hidden' : 'flex',
          )}
        >
          <ConversationList />
        </aside>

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
