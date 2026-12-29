'use client';

import { useRouter } from 'next/navigation';
import { LIVE_DUB_LANGUAGES, type ActiveCallDTO, type CallKind, type ConversationDTO } from '@chat/shared';
import { useNavStore } from '@/stores/nav';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  CheckSquare,
  Download,
  Eraser,
  Flag,
  Image as ImageIcon,
  Images,
  Info,
  Languages,
  Lock,
  Mail,
  MoreVertical,
  Palette,
  Phone,
  Pin,
  PinOff,
  Radio,
  Search,
  ShieldBan,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Timer,
  Trash2,
  Unlock,
  Video,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { usePreferencesStore } from '@/stores/preferences';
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
  onToggleMute?: () => void;
  onToggleFavorite?: () => void;
  onOpenMediaGallery?: () => void;
  onSetDisappearing?: () => void;
  onToggleHighlightsOnly?: () => void;
  onToggleMediaVisibility?: () => void;
  onOpenChatTheme?: () => void;
  onStartVoiceLounge?: () => void;
  onStartSelect?: () => void;
  onExportChat?: () => void;
  onExportChatHtml?: () => void;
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
  onToggleMute,
  onToggleFavorite,
  onOpenMediaGallery,
  onSetDisappearing,
  onToggleHighlightsOnly,
  onToggleMediaVisibility,
  onOpenChatTheme,
  onStartVoiceLounge,
  onStartSelect,
  onExportChat,
  onExportChatHtml,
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
  const chatTranslateLang = usePreferencesStore(
    (s) => s.perChatTranslateLang[conversation.id] ?? 'off',
  );
  const setChatTranslateLang = usePreferencesStore((s) => s.setChatTranslateLang);
  const isGroup = conversation.type === 'group';
  const other = isGroup ? null : getOtherMember(conversation, meId);
  const title = getConversationTitle(conversation, meId);
  const isBlocked = Boolean(conversation.blockedByMe || conversation.blockedByOther);
  const canCall = Boolean(onStartCall) && !isBlocked && (isGroup || !other?.user.isBot);
  const isMuted = Boolean(
    conversation.mutedUntil && new Date(conversation.mutedUntil).getTime() > Date.now(),
  );
  const disappearingLabel =
    conversation.disappearingTtlSec === 86400
      ? '24h'
      : conversation.disappearingTtlSec === 604800
        ? '7d'
        : conversation.disappearingTtlSec === 7776000
          ? '90d'
          : null;

  let subtitle: string;
  if (typingLabel) {
    subtitle = typingLabel;
  } else if (isGroup) {
    const onlineCount = conversation.members.filter(
      (m) => m.user.id !== meId && m.user.online,
    ).length;
    subtitle = `${conversation.members.length} ${conversation.members.length === 1 ? 'member' : 'members'}${onlineCount > 0 ? ` · ${onlineCount} online` : ''}`;
  } else if (other?.user.online) {
    subtitle = 'Online';
  } else {
    subtitle = formatLastSeen(other?.user.lastSeen ?? null);
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-2 backdrop-blur-xs sm:px-4">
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
            {disappearingLabel ? (
              <span
                title="Disappearing messages active"
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              >
                <Timer className="size-2.5" aria-hidden="true" />
                {disappearingLabel}
              </span>
            ) : null}
            {isMuted ? (
              <BellOff className="size-3.5 shrink-0 text-muted-foreground" aria-label="Muted" />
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

      <div className="flex shrink-0 items-center gap-1">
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
              className="size-9 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground sm:bg-muted/60"
            >
              <Phone className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onStartCall('video')}
              aria-label="Video call"
              title="Video call"
              className="size-9 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground sm:bg-muted/60"
            >
              <Video className="size-4" aria-hidden="true" />
            </Button>
            <span aria-hidden="true" className="mx-0.5 hidden h-5 w-px bg-border sm:block" />
          </>
        ) : null}

        {conversation.isSecretChat && onVerifySafety ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onVerifySafety}
            aria-label="Verify safety number"
            title="Verify safety number"
            className="size-9 rounded-full text-emerald-600 hover:bg-accent hover:text-emerald-700 dark:text-emerald-400"
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
          </Button>
        ) : null}

        {onToggleAi ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleAi}
            aria-label="On-device AI assistant"
            title="On-device AI"
            className="hidden size-9 rounded-full text-muted-foreground hover:bg-accent hover:text-[#075E54] sm:inline-flex dark:hover:text-[#25D366]"
          >
            <Sparkles className="size-4" aria-hidden="true" />
          </Button>
        ) : null}

        {onToggleSearch ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleSearch}
            aria-label="Search in conversation"
            title="Search"
            className="hidden size-9 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground sm:inline-flex"
          >
            <Search className="size-4" aria-hidden="true" />
          </Button>
        ) : null}

        {isGroup ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenGroupInfo}
            aria-label="Group info"
            title="Group info"
            className="size-9 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Info className="size-4" aria-hidden="true" />
          </Button>
        ) : null}

        {onMarkUnread ||
        onTogglePin ||
        onToggleArchive ||
        onToggleLock ||
        onToggleMute ||
        onToggleFavorite ||
        onToggleAi ||
        onToggleSearch ||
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
                className="size-9 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <MoreVertical className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="relay-scroll max-h-[75vh] w-68 overflow-y-auto p-2"
            >
              {onToggleMute || onTogglePin || onToggleFavorite || onToggleLock ? (
                <>
                  <div className="grid grid-cols-4 gap-1.5 pb-1">
                    {onToggleMute ? (
                      <DropdownMenuItem
                        onSelect={onToggleMute}
                        aria-label={isMuted ? 'Unmute notifications' : 'Mute notifications'}
                        className={cn(
                          'flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium',
                          isMuted
                            ? 'border-primary/40 bg-accent text-primary'
                            : 'border-transparent bg-muted/60 text-muted-foreground',
                        )}
                      >
                        {isMuted ? (
                          <Bell className="size-4" aria-hidden="true" />
                        ) : (
                          <BellOff className="size-4" aria-hidden="true" />
                        )}
                        <span aria-hidden="true">{isMuted ? 'Unmute' : 'Mute'}</span>
                      </DropdownMenuItem>
                    ) : null}
                    {onTogglePin ? (
                      <DropdownMenuItem
                        onSelect={onTogglePin}
                        aria-label={conversation.pinnedAt ? 'Unpin chat' : 'Pin chat'}
                        className={cn(
                          'flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium',
                          conversation.pinnedAt
                            ? 'border-primary/40 bg-accent text-primary'
                            : 'border-transparent bg-muted/60 text-muted-foreground',
                        )}
                      >
                        {conversation.pinnedAt ? (
                          <PinOff className="size-4" aria-hidden="true" />
                        ) : (
                          <Pin className="size-4" aria-hidden="true" />
                        )}
                        <span aria-hidden="true">{conversation.pinnedAt ? 'Unpin' : 'Pin'}</span>
                      </DropdownMenuItem>
                    ) : null}
                    {onToggleFavorite ? (
                      <DropdownMenuItem
                        onSelect={onToggleFavorite}
                        aria-label={conversation.favorite ? 'Remove favorite' : 'Add to favorites'}
                        className={cn(
                          'flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium',
                          conversation.favorite
                            ? 'border-primary/40 bg-accent text-primary'
                            : 'border-transparent bg-muted/60 text-muted-foreground',
                        )}
                      >
                        <Star
                          className={cn('size-4', conversation.favorite && 'fill-current')}
                          aria-hidden="true"
                        />
                        <span aria-hidden="true">Fav</span>
                      </DropdownMenuItem>
                    ) : null}
                    {onToggleLock ? (
                      <DropdownMenuItem
                        onSelect={onToggleLock}
                        aria-label={conversation.locked ? 'Unlock chat' : 'Lock chat'}
                        className={cn(
                          'flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium',
                          conversation.locked
                            ? 'border-primary/40 bg-accent text-primary'
                            : 'border-transparent bg-muted/60 text-muted-foreground',
                        )}
                      >
                        {conversation.locked ? (
                          <Unlock className="size-4" aria-hidden="true" />
                        ) : (
                          <Lock className="size-4" aria-hidden="true" />
                        )}
                        <span aria-hidden="true">{conversation.locked ? 'Unlock' : 'Lock'}</span>
                      </DropdownMenuItem>
                    ) : null}
                  </div>
                  <DropdownMenuSeparator />
                </>
              ) : null}

              <DropdownMenuLabel>Chat Tools</DropdownMenuLabel>
              {onToggleSearch ? (
                <DropdownMenuItem onSelect={onToggleSearch} className="sm:hidden">
                  <Search className="size-4" aria-hidden="true" />
                  Search in conversation
                </DropdownMenuItem>
              ) : null}
              {onToggleAi ? (
                <DropdownMenuItem onSelect={onToggleAi} className="sm:hidden">
                  <Sparkles className="size-4" aria-hidden="true" />
                  On-device AI assistant
                </DropdownMenuItem>
              ) : null}
              {onOpenMediaGallery ? (
                <DropdownMenuItem onSelect={onOpenMediaGallery}>
                  <Images className="size-4" aria-hidden="true" />
                  Media, links &amp; docs
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onSelect={() => {
                  const cycle = ['off', 'en', 'hi', 'ta', 'te', 'bn', 'es', 'fr', 'ja'];
                  const idx = cycle.indexOf(chatTranslateLang);
                  const next = cycle[(idx + 1) % cycle.length] ?? 'off';
                  setChatTranslateLang(conversation.id, next === 'off' ? null : next);
                }}
              >
                <Languages className="size-4" aria-hidden="true" />
                <span className="flex-1">Live translate</span>
                <span className="text-xs font-medium text-muted-foreground">
                  {chatTranslateLang === 'off'
                    ? 'Off'
                    : (LIVE_DUB_LANGUAGES.find((l) => l.code === chatTranslateLang)?.label ??
                      chatTranslateLang.toUpperCase())}
                </span>
              </DropdownMenuItem>
              {onStartSelect ? (
                <DropdownMenuItem onSelect={onStartSelect}>
                  <CheckSquare className="size-4" aria-hidden="true" />
                  Select messages
                </DropdownMenuItem>
              ) : null}
              {onSetDisappearing ? (
                <DropdownMenuItem onSelect={onSetDisappearing}>
                  <Timer className="size-4" aria-hidden="true" />
                  <span className="flex-1">Disappearing messages</span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {disappearingLabel ?? 'Off'}
                  </span>
                </DropdownMenuItem>
              ) : null}
              {isGroup && onStartVoiceLounge && !activeCall ? (
                <DropdownMenuItem onSelect={onStartVoiceLounge}>
                  <Radio className="size-4 text-[#25D366]" aria-hidden="true" />
                  Start Voice Lounge
                </DropdownMenuItem>
              ) : null}
              {!isGroup && !other?.user.isBot && onOpenStore ? (
                <DropdownMenuItem onSelect={onOpenStore}>
                  <ShoppingBag className="size-4" aria-hidden="true" />
                  Storefront catalog
                </DropdownMenuItem>
              ) : null}

              <DropdownMenuSeparator />
              <DropdownMenuLabel>Appearance &amp; Manage</DropdownMenuLabel>
              {onOpenWallpaper ? (
                <DropdownMenuItem onSelect={onOpenWallpaper}>
                  <ImageIcon className="size-4" aria-hidden="true" />
                  Chat wallpaper
                </DropdownMenuItem>
              ) : null}
              {onOpenChatTheme ? (
                <DropdownMenuItem onSelect={onOpenChatTheme}>
                  <Palette className="size-4" aria-hidden="true" />
                  Chat bubble theme
                </DropdownMenuItem>
              ) : null}
              {isGroup && onToggleHighlightsOnly ? (
                <DropdownMenuItem onSelect={onToggleHighlightsOnly}>
                  <Bell className="size-4" aria-hidden="true" />
                  {conversation.notifyMode === 'highlights'
                    ? 'Alerts: Highlights only'
                    : 'Alerts: All messages'}
                </DropdownMenuItem>
              ) : null}
              {onToggleMediaVisibility ? (
                <DropdownMenuItem onSelect={onToggleMediaVisibility}>
                  <Images className="size-4" aria-hidden="true" />
                  {conversation.mediaVisibility === 'no'
                    ? 'Media visibility: Hidden'
                    : 'Media visibility: Show'}
                </DropdownMenuItem>
              ) : null}
              {onMarkUnread ? (
                <DropdownMenuItem onSelect={onMarkUnread}>
                  <Mail className="size-4" aria-hidden="true" />
                  Mark as unread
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

              {onExportChat || onExportChatHtml ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Export</DropdownMenuLabel>
                  {onExportChat ? (
                    <DropdownMenuItem onSelect={onExportChat}>
                      <Download className="size-4" aria-hidden="true" />
                      Export chat (.txt)
                    </DropdownMenuItem>
                  ) : null}
                  {onExportChatHtml ? (
                    <DropdownMenuItem onSelect={onExportChatHtml}>
                      <Download className="size-4" aria-hidden="true" />
                      Export chat (.html)
                    </DropdownMenuItem>
                  ) : null}
                </>
              ) : null}

              {onClearChat || onToggleBlock || onReport || onDeleteChat ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-danger">Privacy &amp; Danger Zone</DropdownMenuLabel>
                  {onClearChat ? (
                    <DropdownMenuItem onSelect={onClearChat}>
                      <Eraser className="size-4" aria-hidden="true" />
                      Clear chat
                    </DropdownMenuItem>
                  ) : null}
                  {!isGroup && !other?.user.isBot && onToggleBlock ? (
                    <DropdownMenuItem onSelect={onToggleBlock}>
                      <ShieldBan className="size-4" aria-hidden="true" />
                      {conversation.blockedByMe ? 'Unblock user' : 'Block user'}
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
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  );
}
