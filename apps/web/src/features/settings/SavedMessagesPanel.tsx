'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { MessageDTO, MessageReminderDTO } from '@chat/shared';
import { AlarmClock, Bookmark, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatListTime } from '../chat/format';

export function SavedMessagesPanel() {
  const [tab, setTab] = useState<'starred' | 'reminders'>('starred');
  const [items, setItems] = useState<MessageDTO[]>([]);
  const [reminders, setReminders] = useState<MessageReminderDTO[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch<MessageDTO[]>('/api/users/me/starred').catch(() => []),
      apiFetch<MessageReminderDTO[]>('/api/users/me/reminders').catch(() => []),
    ])
      .then(([starred, rems]) => {
        if (!active) return;
        setItems(starred);
        setReminders(rems);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCancelReminder = async (id: string) => {
    try {
      await apiFetch(`/api/users/me/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setReminders((prev) => prev.filter((r) => r.id !== id));
      toast.success('Reminder cancelled');
    } catch {
      toast.error('Could not cancel reminder');
    }
  };

  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="grid grid-cols-2 gap-1 px-3">
        <button
          type="button"
          onClick={() => setTab('starred')}
          className={cn(
            'rounded-full py-1.5 text-xs font-semibold transition-colors',
            tab === 'starred'
              ? 'bg-[#075E54] text-white dark:bg-[#179c67] dark:text-[#041913]'
              : 'bg-muted text-muted-foreground',
          )}
        >
          Starred ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('reminders')}
          className={cn(
            'rounded-full py-1.5 text-xs font-semibold transition-colors',
            tab === 'reminders'
              ? 'bg-[#075E54] text-white dark:bg-[#179c67] dark:text-[#041913]'
              : 'bg-muted text-muted-foreground',
          )}
        >
          Reminders ({reminders.length})
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
          <span>Loading…</span>
        </div>
      ) : tab === 'starred' ? (
        items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <Bookmark className="size-8 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No saved messages</p>
            <p className="text-xs text-muted-foreground">
              Star any message from its menu to keep it right here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border/50 px-2">
            {items.map((msg) => (
              <li key={msg.id}>
                <Link
                  href={`/chat/${msg.conversationId}`}
                  className="block rounded-xl px-3 py-2.5 transition-colors hover:bg-accent/60"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-primary capitalize">
                      {msg.type}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                      {formatListTime(msg.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-foreground">
                    {msg.text || msg.attachment?.name || msg.checklist?.title || msg.poll?.question || 'Saved message'}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : reminders.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <AlarmClock className="size-8 text-muted-foreground/60" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">No reminders</p>
          <p className="text-xs text-muted-foreground">
            Tap &ldquo;Remind me&rdquo; on any message to get a push alert later.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border/50 px-2">
          {reminders.map((rem) => (
            <li key={rem.id} className="flex items-center gap-2 px-2 py-2.5">
              <Link href={`/chat/${rem.conversationId}`} className="min-w-0 flex-1 rounded-lg px-1 py-0.5 hover:bg-accent/60">
                <p className="truncate text-xs font-semibold text-primary">
                  {new Date(rem.remindAt).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm text-foreground">
                  {rem.note || rem.messagePreview}
                </p>
              </Link>
              <button
                type="button"
                onClick={() => void handleCancelReminder(rem.id)}
                aria-label="Cancel reminder"
                className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-danger"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
