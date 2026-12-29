'use client';

import { useState } from 'react';
import type { StoryGroupDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, PenLine, Plus, VolumeX } from 'lucide-react';
import { ChannelsSidebar } from '@/features/channels/ChannelsSidebar';
import { ChatAvatar } from '@/features/chat/ChatAvatar';
import { formatListTime } from '@/features/chat/format';
import { CreateStoryDialog } from '@/features/stories/CreateStoryDialog';
import { StoryViewerModal } from '@/features/stories/StoryViewerModal';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';

export function UpdatesPanel({
  search,
  onCreateChannel,
}: {
  search: string;
  onCreateChannel: () => void;
}) {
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

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['stories'] });
  const myGroup = user ? (groups.find((g) => g.author.id === user.id) ?? null) : null;
  const otherGroups = user ? groups.filter((g) => g.author.id !== user.id) : [];
  const activeOtherGroups = otherGroups.filter((g) => !g.muted);
  const mutedOtherGroups = otherGroups.filter((g) => Boolean(g.muted));
  const orderedGroups = myGroup
    ? [myGroup, ...activeOtherGroups, ...mutedOtherGroups]
    : [...activeOtherGroups, ...mutedOtherGroups];
  const activeGroup = activeAuthorId
    ? (orderedGroups.find((g) => g.author.id === activeAuthorId) ?? null)
    : null;

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-4 pt-2 pb-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Status
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Create text status"
            title="Create text status"
            className="inline-flex size-7 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
          >
            <PenLine className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Add photo or video status"
            title="Add photo or video status"
            className="inline-flex size-7 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
          >
            <Camera className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Horizontal circular status strip */}
      <div className="relay-scroll flex items-start gap-3 overflow-x-auto px-4 pt-1 pb-3">
        {user ? (
          <div className="relative flex shrink-0 flex-col items-center">
            <button
              type="button"
              onClick={() => (myGroup ? setActiveAuthorId(myGroup.author.id) : setCreateOpen(true))}
              className="flex flex-col items-center gap-1.5 rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span
                className={cn(
                  'block rounded-full p-[2px]',
                  myGroup ? 'ring-2 ring-primary' : 'ring-1 ring-border-strong/60',
                )}
              >
                <span className="block rounded-full bg-card p-[2px]">
                  <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="md" />
                </span>
              </span>
              <span className="max-w-16 truncate text-[11px] font-medium text-foreground">
                {myGroup ? `My story (${myGroup.stories.length})` : 'My Status'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              aria-label="Add story"
              title="Add story"
              className="absolute top-7 right-0 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs ring-2 ring-card transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Plus className="size-3 stroke-[2.75]" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {activeOtherGroups.map((g) => (
          <button
            key={g.author.id}
            type="button"
            onClick={() => setActiveAuthorId(g.author.id)}
            className="flex shrink-0 flex-col items-center gap-1.5 rounded-xl transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              className={cn(
                'block rounded-full p-[2px]',
                g.hasUnviewed ? 'ring-2 ring-primary' : 'ring-1 ring-muted-foreground/35',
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
            className="flex shrink-0 flex-col items-center gap-1.5 opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="flex size-11 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 bg-muted/60 text-muted-foreground">
              <VolumeX className="size-4" aria-hidden="true" />
            </span>
            <span className="max-w-16 truncate text-[11px] font-medium text-muted-foreground">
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
                className="flex shrink-0 flex-col items-center gap-1.5 opacity-60 transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="block rounded-full p-[2px] ring-1 ring-muted-foreground/30">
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

      {/* Vertical recent updates list */}
      <div className="border-t border-border/60 pt-2.5">
        <p className="px-4 pb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Recent updates
        </p>
        {activeOtherGroups.length > 0 ? (
          <ul className="space-y-0.5 px-2">
            {activeOtherGroups.map((g) => {
              const latest = g.stories[g.stories.length - 1]!;
              return (
                <li key={g.author.id}>
                  <button
                    type="button"
                    onClick={() => setActiveAuthorId(g.author.id)}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-accent/60"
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
                          size="md"
                        />
                      </span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {g.author.name}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                          {formatListTime(latest.createdAt)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {latest.text ||
                          (latest.kind === 'video'
                            ? 'Video status'
                            : latest.kind === 'audio'
                              ? 'Voice status'
                              : 'Photo status')}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            No recent updates from contacts yet.
          </p>
        )}
      </div>

      <div className="mt-3 border-t border-border/60 px-4 pt-3 pb-1">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Channels
        </h2>
      </div>
      <ChannelsSidebar search={search} onCreate={onCreateChannel} filterMode="all" />

      <CreateStoryDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={refresh} />
      {user ? (
        <StoryViewerModal
          group={activeGroup}
          allGroups={orderedGroups}
          meId={user.id}
          onSelectGroup={(id) => setActiveAuthorId(id)}
          onClose={() => setActiveAuthorId(null)}
          onMutated={refresh}
        />
      ) : null}
    </div>
  );
}
