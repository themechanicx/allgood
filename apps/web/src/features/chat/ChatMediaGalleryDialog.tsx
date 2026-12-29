'use client';

import { useEffect, useState } from 'react';
import type { MessageDTO } from '@chat/shared';
import { ExternalLink, FileText, Image as ImageIcon, Link2, Loader2, Mic } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

type GalleryTab = 'media' | 'docs' | 'links';

const URL_RE = /https?:\/\/[^\s<>()]+/gi;

export function ChatMediaGalleryDialog({
  open,
  onOpenChange,
  conversationId,
  conversationTitle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: string;
  conversationTitle: string;
}) {
  const [tab, setTab] = useState<GalleryTab>('media');
  const [items, setItems] = useState<MessageDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiFetch<MessageDTO[]>(`/api/conversations/${encodeURIComponent(conversationId)}/media?tab=${tab}`)
      .then(setItems)
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [open, conversationId, tab]);

  const extractedLinks =
    tab === 'links'
      ? items.flatMap((m) =>
          (m.text.match(URL_RE) ?? []).map((url, idx) => ({
            key: `${m.id}-${idx}`,
            url,
            text: m.text,
            createdAt: m.createdAt,
          })),
        )
      : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Media, links &amp; docs</DialogTitle>
          <DialogDescription className="truncate">{conversationTitle}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {([
            { id: 'media', label: 'Media', icon: ImageIcon },
            { id: 'docs', label: 'Docs & Audio', icon: FileText },
            { id: 'links', label: 'Links', icon: Link2 },
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                  tab === t.id
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="relay-scroll max-h-80 overflow-y-auto pt-1">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading…
            </div>
          ) : tab === 'media' ? (
            items.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">No shared photos or videos yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {items.map((m) => (
                  <a
                    key={m.id}
                    href={m.attachment?.url || '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted"
                  >
                    {m.type === 'video' && m.attachment?.url ? (
                      <video
                        src={m.attachment.url}
                        muted
                        playsInline
                        className="size-full object-cover"
                      />
                    ) : m.attachment?.url ? (
                      <img
                        src={m.attachment.url}
                        alt={m.attachment.name || 'Shared photo'}
                        className="size-full object-cover transition-transform group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-muted-foreground">
                        <ImageIcon className="size-5" aria-hidden="true" />
                      </div>
                    )}
                    {m.type === 'video' ? (
                      <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 py-0.5 text-[10px] font-medium text-white">
                        Video
                      </span>
                    ) : null}
                  </a>
                ))}
              </div>
            )
          ) : tab === 'docs' ? (
            items.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">No documents or voice notes yet.</p>
            ) : (
              <ul className="divide-y divide-border/70 rounded-xl border border-border">
                {items.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {m.type === 'audio' ? (
                        <Mic className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      ) : (
                        <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">
                          {m.attachment?.name || (m.type === 'audio' ? 'Voice note' : 'Document')}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {new Date(m.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    {m.attachment?.url ? (
                      <a
                        href={m.attachment.url}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-primary hover:bg-muted"
                      >
                        Open
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            )
          ) : extractedLinks.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">No shared links yet.</p>
          ) : (
            <ul className="divide-y divide-border/70 rounded-xl border border-border">
              {extractedLinks.map((l) => (
                <li key={l.key}>
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start justify-between gap-2 px-3 py-2.5 hover:bg-muted/60"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-primary">{l.url}</p>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {new Date(l.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
