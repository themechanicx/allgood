'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ChannelDTO } from '@chat/shared';
import { useQuery } from '@tanstack/react-query';
import { Megaphone, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

export function ChannelsSidebar({
  search,
  onCreate,
}: {
  search: string;
  onCreate: () => void;
}) {
  const pathname = usePathname();
  const q = search.trim();
  const { data: channels = [], isLoading } = useQuery<ChannelDTO[]>({
    queryKey: ['channels', q],
    queryFn: () => apiFetch<ChannelDTO[]>(`/api/channels${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    staleTime: 15_000,
  });

  if (isLoading) {
    return <p className="px-4 py-8 text-center text-xs text-muted-foreground">Loading channels…</p>;
  }

  if (channels.length === 0) {
    return (
      <div className="space-y-3 px-6 py-10 text-center">
        <p className="text-sm text-muted-foreground">No channels yet.</p>
        <Button size="sm" onClick={onCreate}>
          <Plus className="size-4" aria-hidden="true" />
          New channel
        </Button>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border/50">
      {channels.map((ch) => {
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
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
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
  );
}
