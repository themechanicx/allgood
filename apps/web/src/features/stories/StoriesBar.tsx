'use client';

import { useState } from 'react';
import type { StoryGroupDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from '../chat/ChatAvatar';
import { CreateStoryDialog } from './CreateStoryDialog';
import { StoryViewerModal } from './StoryViewerModal';

export function StoriesBar() {
  const user = useAuth((s) => s.user);
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState<StoryGroupDTO | null>(null);

  const { data: groups = [] } = useQuery<StoryGroupDTO[]>({
    queryKey: ['stories'],
    queryFn: () => apiFetch<StoryGroupDTO[]>('/api/stories'),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  if (!user) return null;

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['stories'] });
  const myGroup = groups.find((g) => g.author.id === user.id) ?? null;
  const otherGroups = groups.filter((g) => g.author.id !== user.id);

  return (
    <div className="shrink-0 border-b border-border/60 px-3 py-2">
      <div className="relay-scroll flex items-center gap-2.5 overflow-x-auto pb-0.5">
        <div className="flex shrink-0 flex-col items-center gap-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => (myGroup ? setActiveGroup(myGroup) : setCreateOpen(true))}
              aria-label={myGroup ? 'My story' : 'Your story'}
              className={cn(
                'block rounded-full p-0.5 focus-visible:outline-2 focus-visible:outline-ring',
                myGroup ? 'bg-gradient-to-tr from-emerald-500 to-teal-400' : 'bg-border',
              )}
            >
              <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="sm" />
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              aria-label="Add story"
              className="absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Plus className="size-2.5" aria-hidden="true" />
            </button>
          </div>
          <span className="max-w-12 truncate text-[10px] text-muted-foreground">
            {myGroup ? 'My story' : 'Add'}
          </span>
        </div>

        {otherGroups.map((g) => (
          <button
            key={g.author.id}
            type="button"
            onClick={() => setActiveGroup(g)}
            className="flex shrink-0 flex-col items-center gap-1 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              className={cn(
                'rounded-full p-0.5',
                g.hasUnviewed
                  ? 'bg-gradient-to-tr from-emerald-500 via-teal-400 to-sky-500'
                  : 'bg-border',
              )}
            >
              <ChatAvatar
                name={g.author.name}
                seed={g.author.id}
                avatarUrl={g.author.avatarUrl}
                size="sm"
              />
            </span>
            <span className="max-w-12 truncate text-[10px] text-foreground">
              {g.author.name.split(/\s+/)[0]}
            </span>
          </button>
        ))}
      </div>

      <CreateStoryDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={refresh} />
      <StoryViewerModal
        group={activeGroup}
        meId={user.id}
        onClose={() => setActiveGroup(null)}
        onMutated={refresh}
      />
    </div>
  );
}
