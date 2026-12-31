'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { CallHistoryItemDTO } from '@chat/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Link2,
  Loader2,
  Phone,
  PhoneMissed,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ChatAvatar } from '../chat/ChatAvatar';
import { formatListTime } from '../chat/format';
import { CallLinksDialog } from './CallLinksDialog';
import { callManager } from './webrtc';

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s}s`;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function CallsPanel() {
  const [linksOpen, setLinksOpen] = useState(false);
  const { data: items = [], isLoading, isError, refetch } = useQuery<CallHistoryItemDTO[]>({
    queryKey: ['calls-history'],
    queryFn: () => apiFetch<CallHistoryItemDTO[]>('/api/calls/history'),
    staleTime: 10_000,
  });

  const handleCallBack = (item: CallHistoryItemDTO) => {
    void callManager.startCall(item.conversationId, item.kind).catch(() => {
      toast.error('Could not start call');
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        <span>Loading calls…</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="px-6 py-12 text-center">
        <p className="text-sm text-muted-foreground">Could not load call history.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-2 text-xs font-semibold text-primary hover:underline"
        >
          Retry
        </button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-accent text-primary">
          <Phone className="size-5" aria-hidden="true" />
        </span>
        <p className="text-sm font-semibold text-foreground">No calls yet</p>
        <p className="max-w-xs text-xs text-muted-foreground">
          Open any conversation to start an HD voice or video call.
        </p>
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setLinksOpen(true)}>
          <Link2 className="size-3.5" aria-hidden="true" />
          Create call link
        </Button>
        <CallLinksDialog open={linksOpen} onOpenChange={setLinksOpen} />
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="border-b border-border/50 px-3 py-2">
        <Button type="button" size="sm" variant="outline" className="w-full justify-start gap-2 text-xs" onClick={() => setLinksOpen(true)}>
          <Link2 className="size-3.5 text-primary" aria-hidden="true" />
          Create / schedule call link
        </Button>
      </div>
      <ul className="divide-y divide-border/50">
      {items.map((item) => {
        const isMissed = item.status === 'missed' || item.status === 'declined' || item.status === 'canceled';
        const title =
          item.conversationType === 'group'
            ? item.conversationName || 'Group call'
            : item.peer?.name || 'allgood? user';
        const subtitle =
          item.status === 'completed'
            ? `${item.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} · ${formatDuration(item.durationSec)}`
            : item.status === 'missed'
              ? item.direction === 'outgoing'
                ? 'No answer'
                : 'Missed call'
              : item.status === 'declined'
                ? 'Declined call'
                : 'Canceled call';

        return (
          <li key={item.messageId} className="flex items-center gap-3 px-3 py-2.5 hover:bg-accent/55">
            <ChatAvatar
              name={title}
              seed={item.peer?.id ?? item.conversationId}
              avatarUrl={item.peer?.avatarUrl ?? null}
              isGroup={item.conversationType === 'group'}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className={cn('truncate text-sm font-semibold', isMissed && item.direction === 'incoming' ? 'text-danger' : 'text-foreground')}>
                  {title}
                </span>
                <time
                  dateTime={item.createdAt}
                  className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
                >
                  {formatListTime(item.createdAt)}
                </time>
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                {isMissed ? (
                  <PhoneMissed className="size-3.5 shrink-0 text-danger" aria-hidden="true" />
                ) : item.direction === 'outgoing' ? (
                  <ArrowUpRight className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <ArrowDownLeft className="size-3.5 shrink-0 text-[#25D366]" aria-hidden="true" />
                )}
                <span className={cn('truncate', isMissed && 'text-danger/90')}>{subtitle}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCallBack(item)}
              aria-label={`Call back ${title}`}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-primary transition-colors hover:bg-accent"
            >
              {item.kind === 'video' ? (
                <Video className="size-4.5" aria-hidden="true" />
              ) : (
                <Phone className="size-4" aria-hidden="true" />
              )}
            </button>
          </li>
        );
      })}
      </ul>
      <CallLinksDialog open={linksOpen} onOpenChange={setLinksOpen} />
    </div>
  );
}
