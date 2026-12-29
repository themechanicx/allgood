'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { GlobalSearchResultDTO } from '@chat/shared';
import { FileText, Image as ImageIcon, Link2, Loader2, Mic, Search, Video } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

type SearchFilter = '' | 'image' | 'video' | 'audio' | 'file' | 'link';

const FILTERS: Array<{ id: SearchFilter; label: string }> = [
  { id: '', label: 'All' },
  { id: 'image', label: 'Photos' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'file', label: 'Docs' },
  { id: 'link', label: 'Links' },
];

export function GlobalSearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<SearchFilter>('');
  const [fromDate, setFromDate] = useState('');
  const [results, setResults] = useState<GlobalSearchResultDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (!query.trim() && !type && !fromDate) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (type) params.set('type', type);
      if (fromDate) params.set('from', new Date(`${fromDate}T00:00:00`).toISOString());
      apiFetch<GlobalSearchResultDTO[]>(`/api/conversations/search-all?${params.toString()}`)
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 240);
    return () => window.clearTimeout(timer);
  }, [open, query, type, fromDate]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Search all chats</DialogTitle>
          <DialogDescription>Find messages, photos, videos, audio, documents, or links across conversations.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search messages or file names…"
              className="pl-9"
              autoFocus
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.label}
                type="button"
                onClick={() => setType(f.id)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  type === f.id
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                {f.label}
              </button>
            ))}
            <input
              type="date"
              aria-label="Filter from date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="ml-auto h-7 rounded-lg border border-input bg-background px-2 text-[11px] text-foreground"
            />
          </div>

          <div className="relay-scroll max-h-72 overflow-y-auto rounded-xl border border-border/70">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Searching…
              </div>
            ) : !query.trim() && !type && !fromDate ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Type a keyword or pick a media filter to search across all unlocked chats.
              </p>
            ) : results.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">No matching messages found.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {results.map((r) => {
                  const Icon =
                    r.message.type === 'image'
                      ? ImageIcon
                      : r.message.type === 'video'
                        ? Video
                        : r.message.type === 'audio'
                          ? Mic
                          : r.message.type === 'file'
                            ? FileText
                            : type === 'link'
                              ? Link2
                              : Search;
                  return (
                    <li key={r.message.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          router.push(`/chat/${r.message.conversationId}`);
                        }}
                        className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60"
                      >
                        <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {r.conversationTitle}
                            </p>
                            <span className="shrink-0 text-[10px] text-muted-foreground">
                              {new Date(r.message.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {r.message.text || r.message.attachment?.name || r.message.type}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
