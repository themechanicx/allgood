'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { MessageDTO } from '@chat/shared';
import { Bookmark, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatListTime } from '../chat/format';

export function SavedMessagesPanel() {
  const [items, setItems] = useState<MessageDTO[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<MessageDTO[]>('/api/users/me/starred')
      .then((res) => {
        if (active) setItems(res);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        <span>Loading saved…</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <Bookmark className="size-8 text-muted-foreground/60" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">No saved messages</p>
        <p className="text-xs text-muted-foreground">
          Star any message from its menu to keep it right here.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border/50 px-2 py-1">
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
              {msg.text || msg.attachment?.name || msg.poll?.question || 'Saved message'}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
