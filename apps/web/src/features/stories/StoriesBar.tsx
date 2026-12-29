'use client';

import { useState } from 'react';
import type { StoryGroupDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Plus, VolumeX } from 'lucide-react';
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
  const orderedGroups = myGroup
    ? [myGroup, ...activeOtherGroups, ...mutedOtherGroups]
    : [...activeOtherGroups, ...mutedOtherGroups];
  const activeGroup = activeAuthorId
    ? (orderedGroups.find((g) => g.author.id === activeAuthorId) ?? null)
    : null;

  return (
    <div className="shrink-0 border-b border-border/60 px-3 py-2">
      {/* Executive "My Status — Share a status update" row matching reference designs */}
      <div className="relative flex items-center rounded-2xl transition-colors hover:bg-accent/55">
        <button
          type="button"
          onClick={() => (myGroup ? setActiveAuthorId(myGroup.author.id) : setCreateOpen(true))}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span
            className={cn(
              'block shrink-0 rounded-full p-[2px]',
              myGroup ? 'ring-2 ring-primary' : 'ring-1 ring-border-strong/50',
            )}
          >
            <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="md" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-foreground">
              {myGroup ? `My story (${myGroup.stories.length})` : 'My Status'}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {myGroup ? 'Tap to view your story' : 'Share a status update'}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          aria-label="Add story"
          className="absolute bottom-1 left-9 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs ring-2 ring-card hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus className="size-3 stroke-[2.75]" aria-hidden="true" />
        </button>
      </div>

      {/* Contact stories strip shown only when contacts have active or muted stories */}
      {activeOtherGroups.length > 0 || mutedOtherGroups.length > 0 ? (
        <div className="relay-scroll mt-2 flex items-center gap-3 overflow-x-auto px-1 pb-0.5">
          {activeOtherGroups.map((g) => (
            <button
              key={g.author.id}
              type="button"
              onClick={() => setActiveAuthorId(g.author.id)}
              className="flex shrink-0 flex-col items-center gap-1 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span
                className={cn(
                  'rounded-full p-[2px]',
                  g.hasUnviewed ? 'ring-2 ring-primary' : 'ring-1 ring-muted-foreground/35',
                )}
              >
                <span className="block rounded-full bg-card p-[1.5px]">
                  <ChatAvatar
                    name={g.author.name}
                    seed={g.author.id}
                    avatarUrl={g.author.avatarUrl}
                    size="sm"
                  />
                </span>
              </span>
              <span className="max-w-12 truncate text-[10px] font-medium text-foreground">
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
              <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 bg-muted/60 text-muted-foreground">
                <VolumeX className="size-3.5" aria-hidden="true" />
              </span>
              <span className="max-w-14 truncate text-[10px] font-medium text-muted-foreground">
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
                  <span className="rounded-full p-[2px] ring-1 ring-muted-foreground/30">
                    <span className="block rounded-full bg-card p-[1.5px]">
                      <ChatAvatar
                        name={g.author.name}
                        seed={g.author.id}
                        avatarUrl={g.author.avatarUrl}
                        size="sm"
                      />
                    </span>
                  </span>
                  <span className="max-w-12 truncate text-[10px] font-medium text-muted-foreground">
                    {g.author.name.split(/\s+/)[0]}
                  </span>
                </button>
              ))
            : null}
        </div>
      ) : null}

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
