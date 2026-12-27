'use client';

import Link from 'next/link';
import type { ConversationDTO } from '@chat/shared';
import { ArrowLeft, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ChatAvatar } from './ChatAvatar';
import { formatLastSeen, getConversationTitle, getOtherMember } from './format';

interface ChatHeaderProps {
  conversation: ConversationDTO;
  meId: string;
  typingLabel: string | null;
  onOpenGroupInfo: () => void;
}

export function ChatHeader({
  conversation,
  meId,
  typingLabel,
  onOpenGroupInfo,
}: ChatHeaderProps) {
  const isGroup = conversation.type === 'group';
  const other = isGroup ? null : getOtherMember(conversation, meId);
  const title = getConversationTitle(conversation, meId);

  let subtitle: string;
  if (typingLabel) {
    subtitle = typingLabel;
  } else if (isGroup) {
    subtitle = `${conversation.members.length} ${conversation.members.length === 1 ? 'member' : 'members'}`;
  } else if (other?.user.online) {
    subtitle = 'Online';
  } else {
    subtitle = formatLastSeen(other?.user.lastSeen ?? null);
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2 sm:px-4">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 md:hidden"
        >
          <Link href="/chat" aria-label="Back to conversations">
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
        </Button>

        <ChatAvatar
          name={title}
          seed={isGroup ? conversation.id : (other?.user.id ?? conversation.id)}
          avatarUrl={isGroup ? conversation.avatarUrl : other?.user.avatarUrl}
          online={!isGroup && Boolean(other?.user.online)}
          isGroup={isGroup}
          isBot={!isGroup && Boolean(other?.user.isBot)}
          size="md"
        />

        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold leading-tight text-foreground sm:text-[0.9375rem]">
            {title}
          </h1>
          <p
            aria-live="polite"
            className={cn(
              'truncate text-xs leading-tight',
              typingLabel || (!isGroup && other?.user.online)
                ? 'font-medium text-primary'
                : 'text-muted-foreground',
            )}
          >
            {subtitle}
          </p>
        </div>
      </div>

      {isGroup ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenGroupInfo}
          aria-label="Group info"
          title="Group info"
          className="size-11 shrink-0 md:size-10"
        >
          <Info className="size-5" aria-hidden="true" />
        </Button>
      ) : null}
    </header>
  );
}
