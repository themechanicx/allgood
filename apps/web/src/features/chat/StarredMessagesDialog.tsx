'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { MessageDTO } from '@chat/shared';
import { Loader2, Star } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api';
import { formatListTime } from './format';

interface StarredMessagesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function StarredMessagesDialog({ open, onOpenChange }: StarredMessagesDialogProps) {
  const [items, setItems] = useState<MessageDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiFetch<MessageDTO[]>('/api/users/me/starred')
      .then(setItems)
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Star className="size-4 text-primary" aria-hidden="true" />
            Starred messages
          </DialogTitle>
          <DialogDescription>Quickly jump back to saved messages.</DialogDescription>
        </DialogHeader>

        <div className="relay-scroll max-h-80 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
              Loading…
            </div>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No starred messages yet. Star any message from its menu.
            </p>
          ) : (
            <ul className="divide-y divide-border/70">
              {items.map((msg) => (
                <li key={msg.id}>
                  <Link
                    href={`/chat/${msg.conversationId}`}
                    onClick={() => onOpenChange(false)}
                    className="block rounded-md px-2 py-2.5 transition-colors hover:bg-accent"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-medium text-primary capitalize">
                        {msg.type}
                      </span>
                      <span className="shrink-0 text-[0.6875rem] text-muted-foreground tabular-nums">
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
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
