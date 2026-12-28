'use client';

import { ChannelsSidebar } from '@/features/channels/ChannelsSidebar';
import { StoriesBar } from '@/features/stories/StoriesBar';

export function UpdatesPanel({
  search,
  onCreateChannel,
}: {
  search: string;
  onCreateChannel: () => void;
}) {
  return (
    <div className="flex flex-col">
      <div className="px-4 pt-3 pb-1">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Status
        </h2>
      </div>
      <StoriesBar />
      <div className="px-4 pt-4 pb-1">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Channels
        </h2>
      </div>
      <ChannelsSidebar search={search} onCreate={onCreateChannel} filterMode="all" />
    </div>
  );
}
