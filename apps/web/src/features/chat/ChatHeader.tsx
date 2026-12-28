'use client';

import { useRouter } from 'next/navigation';
import type { ActiveCallDTO, CallKind, ConversationDTO } from '@chat/shared';
import { useNavStore } from '@/stores/nav';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Eraser,
  Flag,
  Image as ImageIcon,
  Info,
  Lock,
  Mail,
  MoreVertical,
  Phone,
  Pin,
  PinOff,
  Search,
  ShieldBan,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Unlock,
  Video,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ChatAvatar } from './ChatAvatar';
import { formatLastSeen, getConversationTitle, getOtherMember } from './format';

interface ChatHeaderProps {
  conversation: ConversationDTO;
  meId: string;
  typingLabel: string | null;
  activeCall?: ActiveCallDTO | null;
  onStartCall?: (kind: CallKind) => void;
  onToggleSearch?: () => void;
  onToggleAi?: () => void;
  onMarkUnread?: () => void;
  onTogglePin?: () => void;
  onToggleArchive?: () => void;
  onToggleLock?: () => void;
  onOpenWallpaper?: () => void;
  onClearChat?: () => void;
  onDeleteChat?: () => void;
  onToggleBlock?: () => void;
  onReport?: () => void;
  onVerifySafety?: () => void;
  onOpenStore?: () => void;
  onOpenGroupInfo: () => void;
}

export function ChatHeader({
  conversation,
  meId,
  typingLabel,
  activeCall = null,
  onStartCall,
  onToggleSearch,
  onToggleAi,
  onMarkUnread,
  onTogglePin,
  onToggleArchive,
  onToggleLock,
  onOpenWallpaper,
  onClearChat,
  onDeleteChat,
  onToggleBlock,
  onReport,
  onVerifySafety,
  onOpenStore,
  onOpenGroupInfo,
}: ChatHeaderProps) {
  const router = useRouter();
  const isGroup = conversation.type === 'group';
  const other = isGroup ? null : getOtherMember(conversation, meId);
  const title = getConversationTitle(conversation, meId);
  const isBlocked = Boolean(conversation.blockedByMe || conversation.blockedByOther);
  const canCall = Boolean(onStartCall) && !isBlocked && (isGroup || !other?.user.isBot);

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
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back to conversations"
          onClick={() => {
            const nav = useNavStore.getState();
            nav.setActiveSection('chats');
            if (nav.visitedChatList) {
              router.back();
            } else {
              router.replace('/chat');
            }
          }}
          className="size-11 shrink-0 md:hidden"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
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
          <h1 className="flex items-center gap-1.5 truncate text-sm font-semibold leading-tight text-foreground sm:text-[0.9375rem]">
            <span className="truncate">{title}</span>
            {conversation.isSecretChat ? (
              <span
                title="End-to-End Encrypted Secret Chat"
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                <Lock className="size-2.5" aria-hidden="true" />
                E2EE
              </span>
            ) : null}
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

      <div className="flex shrink-0 items-center gap-0.5">
        {activeCall && canCall && onStartCall ? (
          <Button
            type="button"
            size="sm"
            onClick={() => onStartCall(activeCall.kind)}
            className="mr-1 h-8 rounded-full px-3 text-xs"
          >
            Join call ({activeCall.participants.length}/4)
          </Button>
        ) : canCall && onStartCall ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onStartCall('audio')}
              aria-label="Voice call"
              title="Voice call"
              className="size-10 text-muted-foreground hover:text-foreground"
            >
              <Phone className="size-4.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onStartCall('video')}
              aria-label="Video call"
              title="Video call"
              className="size-10 text-muted-foreground hover:text-foreground"
            >
              <Video className="size-4.5" aria-hidden="true" />
            </Button>
          </>
        ) : null}

        {conversation.isSecretChat && onVerifySafety ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onVerifySafety}
            aria-label="Verify safety number"
            title="Verify safety number"
            className="size-10 text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
          >
            <ShieldCheck className="size-4.5" aria-hidden="true" />
          </Button>
        ) : null}

        {onToggleAi ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleAi}
            aria-label="On-device AI assistant"
            title="On-device AI"
            className="size-10 text-muted-foreground hover:text-[#075E54] dark:hover:text-[#25D366]"
          >
            <Sparkles className="size-4.5" aria-hidden="true" />
          </Button>
        ) : null}

        {onToggleSearch ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleSearch}
            aria-label="Search in conversation"
            title="Search"
            className="size-10 text-muted-foreground hover:text-foreground"
          >
            <Search className="size-4.5" aria-hidden="true" />
          </Button>
        ) : null}

        {isGroup ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenGroupInfo}
            aria-label="Group info"
            title="Group info"
            className="size-10 text-muted-foreground hover:text-foreground"
          >
            <Info className="size-4.5" aria-hidden="true" />
          </Button>
        ) : null}

        {onMarkUnread ||
        onTogglePin ||
        onToggleArchive ||
        onToggleLock ||
        onOpenWallpaper ||
        onClearChat ||
        onDeleteChat ||
        onToggleBlock ||
        onReport ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Chat options"
                title="More options"
                className="size-10 text-muted-foreground hover:text-foreground"
              >
                <MoreVertical className="size-4.5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {onMarkUnread ? (
                <DropdownMenuItem onSelect={onMarkUnread}>
                  <Mail className="size-4" aria-hidden="true" />
                  Mark as unread
                </DropdownMenuItem>
              ) : null}
              {onTogglePin ? (
                <DropdownMenuItem onSelect={onTogglePin}>
                  {conversation.pinnedAt ? (
                    <PinOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Pin className="size-4" aria-hidden="true" />
                  )}
                  {conversation.pinnedAt ? 'Unpin chat' : 'Pin chat'}
                </DropdownMenuItem>
              ) : null}
              {onToggleArchive ? (
                <DropdownMenuItem onSelect={onToggleArchive}>
                  {conversation.archived ? (
                    <ArchiveRestore className="size-4" aria-hidden="true" />
                  ) : (
                    <Archive className="size-4" aria-hidden="true" />
                  )}
                  {conversation.archived ? 'Unarchive chat' : 'Archive chat'}
                </DropdownMenuItem>
              ) : null}
              {onToggleLock ? (
                <DropdownMenuItem onSelect={onToggleLock}>
                  {conversation.locked ? (
                    <Unlock className="size-4" aria-hidden="true" />
                  ) : (
                    <Lock className="size-4" aria-hidden="true" />
                  )}
                  {conversation.locked ? 'Unlock chat' : 'Lock chat'}
                </DropdownMenuItem>
              ) : null}
              {onOpenWallpaper ? (
                <DropdownMenuItem onSelect={onOpenWallpaper}>
                  <ImageIcon className="size-4" aria-hidden="true" />
                  Chat wallpaper
                </DropdownMenuItem>
              ) : null}
              {!isGroup && !other?.user.isBot && onOpenStore ? (
                <DropdownMenuItem onSelect={onOpenStore}>
                  <ShoppingBag className="size-4" aria-hidden="true" />
                  Storefront catalog
                </DropdownMenuItem>
              ) : null}
              {!isGroup && !other?.user.isBot && onToggleBlock ? (
                <DropdownMenuItem onSelect={onToggleBlock}>
                  <ShieldBan className="size-4" aria-hidden="true" />
                  {conversation.blockedByMe ? 'Unblock user' : 'Block user'}
                </DropdownMenuItem>
              ) : null}
              {onClearChat ? (
                <DropdownMenuItem onSelect={onClearChat}>
                  <Eraser className="size-4" aria-hidden="true" />
                  Clear chat
                </DropdownMenuItem>
              ) : null}
              {onReport ? (
                <DropdownMenuItem onSelect={onReport} className="text-danger focus:text-danger">
                  <Flag className="size-4" aria-hidden="true" />
                  Report
                </DropdownMenuItem>
              ) : null}
              {onDeleteChat ? (
                <DropdownMenuItem onSelect={onDeleteChat} className="text-danger focus:text-danger">
                  <Trash2 className="size-4" aria-hidden="true" />
                  Delete chat
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  );
}
