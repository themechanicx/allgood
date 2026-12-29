'use client';

import { useState } from 'react';
import type { StoryGroupDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, VolumeX } from 'lucide-react';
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
  const [activeAuthorId, setActiveAuthorId] = useState<string | null>(null);

  const [showMuted, setShowMuted] = useState(false);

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
  const activeOtherGroups = otherGroups.filter((g) => !g.muted);
  const mutedOtherGroups = otherGroups.filter((g) => Boolean(g.muted));
  const orderedGroups = myGroup ? [myGroup, ...activeOtherGroups, ...mutedOtherGroups] : [...activeOtherGroups, ...mutedOtherGroups];
  const activeGroup = activeAuthorId
    ? (orderedGroups.find((g) => g.author.id === activeAuthorId) ?? null)
    : null;

  return (
    <div className="shrink-0 border-b border-border/60 px-3 py-2.5">
      <div className="relay-scroll flex items-center gap-3 overflow-x-auto pb-0.5">
        <div className="flex shrink-0 flex-col items-center gap-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => (myGroup ? setActiveAuthorId(myGroup.author.id) : setCreateOpen(true))}
              aria-label={myGroup ? 'My story' : 'Your story'}
              className={cn(
                'block rounded-full p-[2.5px] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-ring',
                myGroup
                  ? 'bg-gradient-to-tr from-[#075E54] via-[#179c67] to-[#25D366]'
                  : 'bg-border/90',
              )}
            >
              <span className="block rounded-full bg-card p-[2px]">
                <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="md" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              aria-label="Add story"
              className="absolute right-0 bottom-0 flex size-5 items-center justify-center rounded-full bg-[#25D366] text-[#04241a] shadow-xs ring-2 ring-card hover:bg-[#1ebc5a] focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Plus className="size-3 stroke-[2.75]" aria-hidden="true" />
            </button>
          </div>
          <span className="max-w-14 truncate text-[11px] font-medium text-muted-foreground">
            {myGroup ? `My story (${myGroup.stories.length})` : 'My Status'}
          </span>
        </div>

        {activeOtherGroups.map((g) => (
          <button
            key={g.author.id}
            type="button"
            onClick={() => setActiveAuthorId(g.author.id)}
            className="flex shrink-0 flex-col items-center gap-1 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              className={cn(
                'rounded-full p-[2.5px]',
                g.hasUnviewed
                  ? 'bg-gradient-to-tr from-[#075E54] via-[#179c67] to-[#25D366]'
                  : 'bg-muted-foreground/35',
              )}
            >
              <span className="block rounded-full bg-card p-[2px]">
                <ChatAvatar
                  name={g.author.name}
                  seed={g.author.id}
                  avatarUrl={g.author.avatarUrl}
                  size="md"
                />
              </span>
            </span>
            <span className="max-w-14 truncate text-[11px] font-medium text-foreground">
              {g.author.name.split(/\s+/)[0]}
            </span>
          </button>
        ))}

        {mutedOtherGroups.length > 0 ? (
          <button
            type="button"
            onClick={() => setShowMuted((v) => !v)}
            aria-expanded={showMuted}
            className="flex shrink-0 flex-col items-center gap-1 opacity-75 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="flex size-11 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 bg-muted/60 text-muted-foreground">
              <VolumeX className="size-4" aria-hidden="true" />
            </span>
            <span className="max-w-16 truncate text-[10px] font-medium text-muted-foreground">
              Muted ({mutedOtherGroups.length})
            </span>
          </button>
        ) : null}

        {showMuted
          ? mutedOtherGroups.map((g) => (
              <button
                key={g.author.id}
                type="button"
                onClick={() => setActiveAuthorId(g.author.id)}
                className="flex shrink-0 flex-col items-center gap-1 opacity-60 transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="rounded-full bg-muted-foreground/30 p-[2.5px]">
                  <span className="block rounded-full bg-card p-[2px]">
                    <ChatAvatar
                      name={g.author.name}
                      seed={g.author.id}
                      avatarUrl={g.author.avatarUrl}
                      size="md"
                    />
                  </span>
                </span>
                <span className="max-w-14 truncate text-[11px] font-medium text-muted-foreground">
                  {g.author.name.split(/\s+/)[0]}
                </span>
              </button>
            ))
          : null}
      </div>

      <CreateStoryDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={refresh} />
      <StoryViewerModal
        group={activeGroup}
        allGroups={orderedGroups}
        meId={user.id}
        onSelectGroup={(id) => setActiveAuthorId(id)}
        onClose={() => setActiveAuthorId(null)}
        onMutated={refresh}
      />
    </div>
  );
}
