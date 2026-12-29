'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ChannelDTO } from '@chat/shared';
import { useQuery } from '@tanstack/react-query';
import { Megaphone, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

type ChannelFilter = 'all' | 'following' | 'explore';

export function ChannelsSidebar({
  search,
  onCreate,
  filterMode,
}: {
  search: string;
  onCreate: () => void;
  filterMode?: ChannelFilter;
}) {
  const pathname = usePathname();
  const [localFilter, setLocalFilter] = useState<ChannelFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const activeFilter = filterMode ?? localFilter;
  const q = search.trim();
  const qs = new URLSearchParams();
  if (q) qs.set('q', q);
  if (categoryFilter) qs.set('category', categoryFilter);
  const queryString = qs.toString();
  const { data: channels = [], isLoading } = useQuery<ChannelDTO[]>({
    queryKey: ['channels', q, categoryFilter],
    queryFn: () => apiFetch<ChannelDTO[]>(`/api/channels${queryString ? `?${queryString}` : ''}`),
    staleTime: 15_000,
  });

  const filtered = channels.filter((ch) => {
    if (activeFilter === 'following') return ch.isFollowing;
    if (activeFilter === 'explore') return !ch.isFollowing;
    return true;
  });

  return (
    <div className="flex flex-col">
      {!filterMode ? (
        <div className="flex items-center gap-1.5 px-3 pt-1 pb-2.5">
          {([
            ['all', 'All'],
            ['following', 'Following'],
            ['explore', 'Explore'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLocalFilter(id)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                localFilter === id
                  ? 'bg-[#075E54] text-white dark:bg-[#179c67] dark:text-[#041913]'
                  : 'bg-muted text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="relay-scroll flex items-center gap-1 overflow-x-auto px-3 pb-2">
        {(['', 'news', 'tech', 'sports', 'entertainment', 'education', 'lifestyle'] as const).map((cat) => (
          <button
            key={cat || 'all-cat'}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize transition-colors',
              categoryFilter === cat
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {cat || 'All topics'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="px-4 py-8 text-center text-xs text-muted-foreground">Loading channels…</p>
      ) : filtered.length === 0 ? (
        <div className="space-y-3 px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            {activeFilter === 'following'
              ? 'Not following any channels yet.'
              : activeFilter === 'explore'
                ? 'No new channels to explore.'
                : 'No channels yet.'}
          </p>
          <Button size="sm" onClick={onCreate}>
            <Plus className="size-4" aria-hidden="true" />
            New channel
          </Button>
        </div>
      ) : (
        <ul className="divide-y divide-border/50">
          {filtered.map((ch) => {
            const active = pathname === `/channels/${ch.id}`;
            return (
              <li key={ch.id}>
                <Link
                  href={`/channels/${ch.id}`}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2.5 transition-colors',
                    active ? 'bg-accent' : 'hover:bg-accent/60',
                  )}
                >
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
                    <Megaphone className="size-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{ch.title}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        {ch.followerCount}
                      </span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      @{ch.handle} · {ch.isFollowing ? 'Following' : 'Public'}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
