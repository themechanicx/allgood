'use client';

import { useState } from 'react';
import type { StoryGroupDTO } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, PenLine, Plus } from 'lucide-react';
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

  const { data: groups = [] } = useQuery<StoryGroupDTO[]>({
    queryKey: ['stories'],
    queryFn: () => apiFetch<StoryGroupDTO[]>('/api/stories'),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['stories'] });
  const myGroup = user ? (groups.find((g) => g.author.id === user.id) ?? null) : null;
  const recentGroups = user ? groups.filter((g) => g.author.id !== user.id) : [];
  const orderedGroups = myGroup ? [myGroup, ...recentGroups] : recentGroups;
  const activeGroup = activeAuthorId
    ? (orderedGroups.find((g) => g.author.id === activeAuthorId) ?? null)
    : null;

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-4 pt-3 pb-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Status
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Create text status"
            className="inline-flex size-7 items-center justify-center rounded-full text-primary hover:bg-accent"
          >
            <PenLine className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Add photo or video status"
            className="inline-flex size-7 items-center justify-center rounded-full text-primary hover:bg-accent"
          >
            <Camera className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {user ? (
        <button
          type="button"
          onClick={() => (myGroup ? setActiveAuthorId(myGroup.author.id) : setCreateOpen(true))}
          className="mx-2 flex items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-accent/60"
        >
          <span className="relative">
            <span
              className={cn(
                'block rounded-full p-[2px]',
                myGroup ? 'bg-gradient-to-tr from-[#075E54] to-[#25D366]' : 'bg-border',
              )}
            >
              <span className="block rounded-full bg-card p-[1.5px]">
                <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="md" />
              </span>
            </span>
            <span className="absolute right-0 bottom-0 flex size-4.5 items-center justify-center rounded-full bg-[#25D366] text-[#04241a] ring-2 ring-card">
              <Plus className="size-2.5 stroke-[3]" aria-hidden="true" />
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">My Status</p>
            <p className="truncate text-xs text-muted-foreground">
              {myGroup
                ? `${myGroup.stories.length} update${myGroup.stories.length === 1 ? '' : 's'} · ${formatListTime(myGroup.stories[myGroup.stories.length - 1]!.createdAt)}`
                : 'Tap to add status update'}
            </p>
          </div>
        </button>
      ) : null}

      {recentGroups.length > 0 ? (
        <div className="mt-2">
          <p className="px-4 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Recent updates
          </p>
          <ul className="space-y-0.5 px-2">
            {recentGroups.map((g) => {
              const latest = g.stories[g.stories.length - 1]!;
              return (
                <li key={g.author.id}>
                  <button
                    type="button"
                    onClick={() => setActiveAuthorId(g.author.id)}
                    className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-accent/60"
                  >
                    <span
                      className={cn(
                        'rounded-full p-[2px]',
                        g.hasUnviewed
                          ? 'bg-gradient-to-tr from-[#075E54] via-[#179c67] to-[#25D366]'
                          : 'bg-muted-foreground/35',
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
                        {latest.text || (latest.kind === 'video' ? 'Video status' : 'Photo status')}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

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
