'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CommunityDTO } from '@chat/shared';
import { useQuery } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

export function CommunitiesSidebar({
  search,
  onCreate,
}: {
  search: string;
  onCreate: () => void;
}) {
  const pathname = usePathname();
  const q = search.trim();
  const { data: communities = [], isLoading } = useQuery<CommunityDTO[]>({
    queryKey: ['communities', q],
    queryFn: () =>
      apiFetch<CommunityDTO[]>(`/api/communities${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    staleTime: 15_000,
  });

  if (isLoading) {
    return <p className="px-4 py-8 text-center text-xs text-muted-foreground">Loading communities…</p>;
  }
  if (communities.length === 0) {
    return (
      <div className="space-y-3 px-6 py-10 text-center">
        <p className="text-sm text-muted-foreground">No communities yet.</p>
        <Button size="sm" onClick={onCreate}>
          <Plus className="size-4" aria-hidden="true" />
          New community
        </Button>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border/50">
      {communities.map((comm) => {
        const active = pathname === `/communities/${comm.id}`;
        return (
          <li key={comm.id}>
            <Link
              href={`/communities/${comm.id}`}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 transition-colors',
                active ? 'bg-accent' : 'hover:bg-accent/60',
              )}
            >
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Building2 className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{comm.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {comm.memberCount} members · {comm.topics.length} topics
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
