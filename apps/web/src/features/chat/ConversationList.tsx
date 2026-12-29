'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import type { ChannelDTO, CommunityDTO, ConversationDTO, PublicUser } from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  FolderPlus,
  LayoutGrid,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Monitor,
  Moon,
  MoreHorizontal,
  MoreVertical,
  Phone,
  Pin,
  PinOff,
  Plus,
  Radio,
  Search,
  Sparkles,
  SquarePen,
  Star,
  Sun,
  Trash2,
  Unlock,
  User,
  UserCog,
  Users,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CallsPanel } from '@/features/calls/CallsPanel';
import { ChannelsSidebar } from '@/features/channels/ChannelsSidebar';
import { CreateChannelDialog } from '@/features/channels/CreateChannelDialog';
import { CommunitiesSidebar } from '@/features/communities/CommunitiesSidebar';
import { CreateCommunityDialog } from '@/features/communities/CreateCommunityDialog';
import { NearbyDropDialog } from '@/features/nearby/NearbyDropDialog';
import { AppsPanel } from '@/features/platform/AppsPanel';
import { PlatformHubDialog } from '@/features/platform/PlatformHubDialog';
import { CreateRoomDialog } from '@/features/rooms/CreateRoomDialog';
import { BackupDialog } from '@/features/settings/BackupDialog';
import { ProfilePanel } from '@/features/settings/ProfilePanel';
import { SavedMessagesPanel } from '@/features/settings/SavedMessagesPanel';
import { SettingsPanel } from '@/features/settings/SettingsPanel';
import { StoriesBar } from '@/features/stories/StoriesBar';
import { UpdatesPanel } from '@/features/updates/UpdatesPanel';
import { apiFetch } from '@/lib/api';
import { shouldHideLockedChats, useChatLockStore, verifyChatLockSecretCode } from '@/lib/chatLock';
import { clearOfflineCache } from '@/lib/offlineDb';
import { unsubscribeWebPush } from '@/lib/push';
import { disconnectSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useNavStore, type NavSection } from '@/stores/nav';
import { usePreferencesStore } from '@/stores/preferences';
import { ChatAvatar } from './ChatAvatar';
import {
  formatListTime,
  formatTypingText,
  getConversationTitle,
  getOtherMember,
  getSenderName,
} from './format';
import { StatusTicks } from './MessageBubble';
import { BroadcastListDialog } from './BroadcastListDialog';
import { GlobalSearchDialog } from './GlobalSearchDialog';
import { NewChatDialog } from './NewChatDialog';
import { NewGroupDialog } from './NewGroupDialog';
import { ProfileSettingsDialog } from './ProfileSettingsDialog';
import { StarredMessagesDialog } from './StarredMessagesDialog';
import { messageStatus } from './ticks';
import { CONVERSATIONS_QUERY_KEY, useConversations } from './useConversations';
import { useTypingStore } from './useTypingStore';
import { removeConversationFromList, upsertConversation } from './messageCache';

const CONTENT_PREVIEW_TYPES = new Set([
  'text',
  'image',
  'video',
  'file',
  'audio',
  'poll',
  'checklist',
  'event',
  'location',
  'contact',
  'sticker',
]);

const SECTION_TITLES: Record<NavSection, string> = {
  chats: 'Chats',
  calls: 'Calls',
  communities: 'Communities',
  channels: 'Channels',
  updates: 'Updates',
  apps: 'Apps',
  saved: 'Saved',
  settings: 'Settings',
  profile: 'Profile',
};

function ConversationRow({
  conversation,
  meId,
  isActive,
  folders,
  onMetaUpdate,
  onDeleteChat,
}: {
  conversation: ConversationDTO;
  meId: string;
  isActive: boolean;
  folders: string[];
  onMetaUpdate: (
    convId: string,
    body: {
      pinned?: boolean;
      archived?: boolean;
      folder?: string | null;
      locked?: boolean;
      mutedUntil?: string | null;
      favorite?: boolean;
      notifyMode?: 'all' | 'highlights';
    },
  ) => void;
  onDeleteChat: (convId: string) => void;
}) {
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const typingUserIds = useTypingStore((s) => s.typingByConv[conversation.id]);
  const modesByKey = useTypingStore((s) => s.modesByKey);
  const isGroup = conversation.type === 'group';
  const other = isGroup ? null : getOtherMember(conversation, meId);
  const title = getConversationTitle(conversation, meId);
  const typingLabel = typingUserIds
    ? formatTypingText(typingUserIds, conversation, meId, modesByKey)
    : null;
  const isMuted = Boolean(
    conversation.mutedUntil && new Date(conversation.mutedUntil).getTime() > Date.now(),
  );
  const draftText = (() => {
    if (isActive || conversation.locked || typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(`relay:draft:${conversation.id}`)?.trim() ?? '';
    } catch {
      return '';
    }
  })();

  const last = conversation.lastMessage;
  const isOwnLast =
    last !== null && CONTENT_PREVIEW_TYPES.has(last.type) && last.senderId === meId;
  const status =
    !conversation.locked && isOwnLast && last && !last.deletedAt
      ? messageStatus(last, conversation, meId)
      : null;

  let previewText = 'No messages yet';
  let previewIsSystem = false;
  if (conversation.locked) {
    previewText = 'Locked chat';
    previewIsSystem = true;
  } else if (last) {
    let body = last.text;
    if (last.deletedAt) {
      body = 'Message unsent';
      previewIsSystem = true;
    } else if (last.viewOnce) {
      body = last.type === 'video' ? '1× View-once video' : '1× View-once photo';
    } else if (last.ephemeral) {
      body = 'Whisper message';
    } else if (last.type === 'image') {
      body = 'Photo';
    } else if (last.type === 'video') {
      body = 'Video';
    } else if (last.type === 'audio') {
      body = 'Voice message';
    } else if (last.type === 'file') {
      body = last.attachment?.name ?? 'File';
    } else if (last.type === 'poll') {
      body = last.poll?.question ? `Poll: ${last.poll.question}` : 'Poll';
    } else if (last.type === 'checklist') {
      body = last.checklist?.title ? `Checklist: ${last.checklist.title}` : 'Checklist';
    } else if (last.type === 'event') {
      body = last.event?.title ? `Event: ${last.event.title}` : last.text || 'Event';
    } else if (last.type === 'location') {
      body = last.location?.label || 'Location';
    } else if (last.type === 'contact') {
      body = last.contactCard?.name ? `Contact: ${last.contactCard.name}` : 'Contact';
    } else if (last.type === 'sticker') {
      body = last.sticker?.emoji ? `${last.sticker.emoji} Sticker` : 'Sticker';
    } else if (last.type === 'system' || last.type === 'call') {
      previewIsSystem = true;
    }

    if (last.type === 'system' || last.type === 'call') {
      previewText = body;
    } else if (isGroup && !isOwnLast) {
      const firstName = getSenderName(last.senderId, conversation).split(/\s+/)[0] ?? 'Member';
      previewText = `${firstName}: ${body}`;
    } else {
      previewText = body;
    }
  }

  const timestamp = last?.createdAt ?? conversation.updatedAt;

  return (
    <div
      onTouchStart={(e) => {
        const t = e.touches[0];
        touchStartRef.current = t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        const t = e.changedTouches[0];
        if (!start || !t) return;
        const dx = start.x - t.clientX;
        const dy = Math.abs(start.y - t.clientY);
        if (dx > 85 && dy < 35) {
          onMetaUpdate(conversation.id, { archived: !conversation.archived });
        }
      }}
      className={cn(
        'group/row relative mx-2 my-0.5 flex items-center rounded-2xl transition-colors',
        isActive ? 'bg-accent ring-1 ring-primary/15' : 'hover:bg-accent/60',
      )}
    >
      <Link
        href={`/chat/${conversation.id}`}
        aria-current={isActive ? 'page' : undefined}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-2.5 py-2.5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
      >
        <ChatAvatar
          name={title}
          seed={isGroup ? conversation.id : (other?.user.id ?? conversation.id)}
          avatarUrl={isGroup ? conversation.avatarUrl : other?.user.avatarUrl}
          online={!isGroup && Boolean(other?.user.online)}
          isGroup={isGroup}
          isBot={!isGroup && Boolean(other?.user.isBot)}
          size="md"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {conversation.isSecretChat ? (
                <Lock className="size-3 shrink-0 text-emerald-500" aria-label="End-to-end encrypted" />
              ) : conversation.locked ? (
                <Lock className="size-3 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Locked chat" />
              ) : null}
              <span className="truncate text-sm font-semibold text-foreground">{title}</span>
              {!isGroup && other?.user.isBot ? (
                <span
                  title="Bot"
                  className="inline-flex shrink-0 items-center text-muted-foreground"
                >
                  <Bot className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">Bot</span>
                </span>
              ) : null}
            </div>
            <time
              dateTime={timestamp}
              className={cn(
                'shrink-0 text-[0.6875rem] tabular-nums',
                conversation.unreadCount > 0 ? 'font-semibold text-primary' : 'text-muted-foreground',
              )}
            >
              {formatListTime(timestamp)}
            </time>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              {typingLabel ? (
                <span className="truncate text-xs font-medium text-primary">{typingLabel}</span>
              ) : draftText ? (
                <span className="truncate text-xs">
                  <span className="font-semibold text-primary">Draft: </span>
                  <span className="text-muted-foreground">{draftText}</span>
                </span>
              ) : (
                <>
                  {status ? <StatusTicks status={status} variant="list" /> : null}
                  <span
                    className={cn(
                      'truncate text-xs',
                      previewIsSystem ? 'italic text-muted-foreground' : 'text-muted-foreground',
                      conversation.unreadCount > 0 && 'font-medium text-foreground/85',
                    )}
                  >
                    {previewText}
                  </span>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {conversation.favorite ? (
                <Star className="size-3 fill-amber-400 text-amber-500" aria-label="Favorite" />
              ) : null}
              {isMuted ? (
                <BellOff className="size-3 text-muted-foreground" aria-label="Muted" />
              ) : null}
              {conversation.pinnedAt ? (
                <Pin className="size-3 text-muted-foreground" aria-label="Pinned" />
              ) : null}
              {conversation.unreadCount > 0 ? (
                <span
                  aria-label={`${conversation.unreadCount} unread`}
                  className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--badge-bg)] px-1.5 text-[0.6875rem] font-bold leading-none text-[var(--badge-fg)] tabular-nums"
                >
                  {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
                </span>
              ) : conversation.markedUnread ? (
                <span
                  aria-label="Marked unread"
                  className="size-2.5 shrink-0 rounded-full bg-[#25D366]"
                />
              ) : null}
            </div>
          </div>
        </div>
      </Link>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Chat actions for ${title}`}
            className="mr-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-70 transition-opacity hover:bg-background hover:text-foreground md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100"
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onSelect={() => onMetaUpdate(conversation.id, { pinned: !conversation.pinnedAt })}
          >
            {conversation.pinnedAt ? <PinOff className="size-4" /> : <Pin className="size-4" />}
            {conversation.pinnedAt ? 'Unpin chat' : 'Pin chat'}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => onMetaUpdate(conversation.id, { favorite: !conversation.favorite })}
          >
            <Star
              className={cn('size-4', conversation.favorite && 'fill-amber-400 text-amber-500')}
            />
            {conversation.favorite ? 'Remove favorite' : 'Favorite'}
          </DropdownMenuItem>
          {conversation.type === 'group' ? (
            <DropdownMenuItem
              onSelect={() =>
                onMetaUpdate(conversation.id, {
                  notifyMode: conversation.notifyMode === 'highlights' ? 'all' : 'highlights',
                })
              }
            >
              <Bell className="size-4" />
              {conversation.notifyMode === 'highlights'
                ? 'Alerts: All messages'
                : 'Alerts: Highlights only'}
            </DropdownMenuItem>
          ) : null}
          {isMuted ? (
            <DropdownMenuItem onSelect={() => onMetaUpdate(conversation.id, { mutedUntil: null })}>
              <Bell className="size-4" />
              Unmute
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem
                onSelect={() =>
                  onMetaUpdate(conversation.id, {
                    mutedUntil: new Date(Date.now() + 8 * 3600_000).toISOString(),
                  })
                }
              >
                <BellOff className="size-4" />
                Mute 8 hours
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onMetaUpdate(conversation.id, {
                    mutedUntil: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
                  })
                }
              >
                <BellOff className="size-4" />
                Mute 1 week
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onMetaUpdate(conversation.id, {
                    mutedUntil: new Date(Date.now() + 10 * 365 * 24 * 3600_000).toISOString(),
                  })
                }
              >
                <BellOff className="size-4" />
                Mute always
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem
            onSelect={() => onMetaUpdate(conversation.id, { archived: !conversation.archived })}
          >
            {conversation.archived ? (
              <ArchiveRestore className="size-4" />
            ) : (
              <Archive className="size-4" />
            )}
            {conversation.archived ? 'Unarchive' : 'Archive'}
          </DropdownMenuItem>
          {!conversation.locked ? (
            <DropdownMenuItem
              onSelect={() => onMetaUpdate(conversation.id, { locked: true })}
            >
              <Lock className="size-4" />
              Lock chat
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem asChild>
              <Link href={`/chat/${conversation.id}`}>
                <Unlock className="size-4" />
                Open to unlock
              </Link>
            </DropdownMenuItem>
          )}
          {folders.length > 0 ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[11px]">Move to folder</DropdownMenuLabel>
              {folders.map((folder) => {
                const selected = conversation.folder === folder;
                return (
                  <DropdownMenuItem
                    key={folder}
                    onSelect={() =>
                      onMetaUpdate(conversation.id, { folder: selected ? null : folder })
                    }
                  >
                    <span className="flex-1 truncate">{folder}</span>
                    {selected ? <Check className="size-3.5 text-primary" /> : null}
                  </DropdownMenuItem>
                );
              })}
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => onDeleteChat(conversation.id)}
            className="text-danger focus:text-danger"
          >
            <Trash2 className="size-4" />
            Delete chat
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function ConversationList() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams<{ id?: string | string[] }>();
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();

  const user = useAuth((s) => s.user);
  const tabScopedDemo = useAuth((s) => s.tabScopedDemo);
  const clearAuth = useAuth((s) => s.clear);

  const activeSection = useNavStore((s) => s.activeSection);
  const setActiveSection = useNavStore((s) => s.setActiveSection);

  useEffect(() => {
    if (pathname?.startsWith('/channels')) {
      setActiveSection('channels');
    } else if (pathname?.startsWith('/communities')) {
      setActiveSection('communities');
    }
  }, [pathname, setActiveSection]);

  const [chatChip, setChatChip] = useState<'all' | 'unread' | 'groups' | 'favorites' | `folder:${string}`>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newSecretOpen, setNewSecretOpen] = useState(false);
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newCommunityOpen, setNewCommunityOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [starredOpen, setStarredOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [secretRevealed, setSecretRevealed] = useState(false);

  const { data: conversations, isLoading, isError, refetch } = useConversations();

  const activeId = typeof params?.id === 'string' ? params.id : null;
  const meId = user?.id ?? '';

  const clearExplicitTheme = usePreferencesStore((s) => s.clearExplicitTheme);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const q = filter.trim();
    if (!q || !meId) {
      setSecretRevealed(false);
      return;
    }
    let alive = true;
    void verifyChatLockSecretCode(meId, q).then((ok) => {
      if (alive) setSecretRevealed(ok);
    });
    return () => {
      alive = false;
    };
  }, [filter, meId]);
  const folders = useMemo(
    () =>
      Array.isArray(user?.chatFolders) && user.chatFolders.length > 0
        ? user.chatFolders
        : ['Work', 'Family', 'Personal'],
    [user?.chatFolders],
  );

  const totalUnreadChats = useMemo(
    () => (conversations ?? []).filter((c) => !c.archived && (c.unreadCount > 0 || c.markedUnread)).length,
    [conversations],
  );
  const totalUnreadCount = useMemo(
    () => (conversations ?? []).reduce((sum, c) => sum + (c.archived ? 0 : c.unreadCount || 0), 0),
    [conversations],
  );

  const archivedConversations = useMemo(
    () => (conversations ?? []).filter((c) => Boolean(c.archived)),
    [conversations],
  );

  const filteredConversations = useMemo(() => {
    const hideLocked = meId ? shouldHideLockedChats(meId) && !secretRevealed : false;
    let list = (conversations ?? []).filter((c) => {
      if (hideLocked && c.locked) return false;
      return showArchived ? Boolean(c.archived) : !c.archived;
    });
    if (chatChip === 'unread') {
      list = list.filter((c) => c.unreadCount > 0 || c.markedUnread);
    } else if (chatChip === 'groups') {
      list = list.filter((c) => c.type === 'group');
    } else if (chatChip === 'favorites') {
      list = list.filter((c) => Boolean(c.favorite));
    } else if (chatChip.startsWith('folder:')) {
      const targetFolder = chatChip.slice(7);
      list = list.filter((c) => c.folder === targetFolder);
    }
    const q = filter.trim().toLowerCase();
    if (q) {
      list = list.filter((conv) => {
        const title = getConversationTitle(conv, meId).toLowerCase();
        const lastText = conv.locked ? '' : (conv.lastMessage?.text.toLowerCase() ?? '');
        return title.includes(q) || lastText.includes(q);
      });
    }
    return [...list].sort((a, b) => {
      const pa = a.pinnedAt ? Date.parse(a.pinnedAt) : 0;
      const pb = b.pinnedAt ? Date.parse(b.pinnedAt) : 0;
      if (pa !== pb) return pb - pa;
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
  }, [conversations, chatChip, filter, meId, showArchived, secretRevealed]);

  const handleMetaUpdate = (
    convId: string,
    body: {
      pinned?: boolean;
      archived?: boolean;
      folder?: string | null;
      locked?: boolean;
      mutedUntil?: string | null;
      favorite?: boolean;
      notifyMode?: 'all' | 'highlights';
    },
  ) => {
    void apiFetch<ConversationDTO>(`/api/conversations/${encodeURIComponent(convId)}/meta`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
      .then((updated) => {
        queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
          upsertConversation(prev, updated),
        );
        if (body.locked) {
          useChatLockStore.getState().lockConversation(convId);
        }
        if (body.archived !== undefined) {
          toast.success(body.archived ? 'Chat archived' : 'Chat unarchived');
        } else if (body.pinned !== undefined) {
          toast.success(body.pinned ? 'Chat pinned' : 'Chat unpinned');
        } else if (body.favorite !== undefined) {
          toast.success(body.favorite ? 'Added to favorites' : 'Removed from favorites');
        } else if (body.mutedUntil !== undefined) {
          toast.success(body.mutedUntil ? 'Chat muted' : 'Chat unmuted');
        } else if (body.folder !== undefined) {
          toast.success(body.folder ? `Moved to ${body.folder}` : 'Removed from folder');
        } else if (body.locked !== undefined) {
          toast.success(body.locked ? 'Chat locked' : 'Chat unlocked');
        }
      })
      .catch(() => toast.error('Could not update chat'));
  };

  const handleDeleteChatFromList = (convId: string) => {
    void apiFetch<void>(`/api/conversations/${encodeURIComponent(convId)}`, {
      method: 'DELETE',
    })
      .then(() => {
        queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
          removeConversationFromList(prev, convId),
        );
        queryClient.removeQueries({ queryKey: ['messages', convId] });
        if (activeId === convId) router.replace('/chat');
        toast.success('Chat deleted');
      })
      .catch(() => toast.error('Could not delete chat'));
  };

  const handleSaveFolders = async (nextFolders: string[]) => {
    try {
      const updated = await apiFetch<PublicUser>('/api/users/me/folders', {
        method: 'PUT',
        body: JSON.stringify({ folders: nextFolders }),
      });
      const auth = useAuth.getState();
      if (auth.accessToken) {
        auth.setSession({ user: updated, accessToken: auth.accessToken, tabScopedDemo: auth.tabScopedDemo });
      }
      toast.success('Folders updated');
    } catch {
      toast.error('Could not update folders');
    }
  };

  const handleSignOut = async () => {
    if (!tabScopedDemo) {
      await unsubscribeWebPush().catch(() => undefined);
      await apiFetch('/api/auth/logout', { method: 'POST', skipAuthRefresh: true }).catch(
        () => undefined,
      );
    }
    disconnectSocket();
    useTypingStore.getState().clearAll();
    useNavStore.getState().setActiveSection('chats');
    useChatLockStore.getState().lockAll();
    queryClient.clear();
    void clearOfflineCache();
    clearAuth();
    router.replace('/login');
  };

  const showSearchInput =
    searchOpen ||
    activeSection === 'chats' ||
    activeSection === 'channels' ||
    activeSection === 'communities';

  const handleFabClick = () => {
    if (activeSection === 'channels') {
      setNewChannelOpen(true);
    } else if (activeSection === 'communities') {
      setNewCommunityOpen(true);
    } else {
      setNewChatOpen(true);
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-card">
      {/* Header: Mobile shows Relay® logo + actions; Desktop shows active section heading + actions */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 px-3.5 lg:border-b lg:border-border/60">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href="/chat"
            onClick={() => setActiveSection('chats')}
            className="inline-flex min-w-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-ring lg:hidden"
          >
            <BrandMark size="sm" />
          </Link>
          <h1 className="hidden truncate text-xl font-bold tracking-tight text-foreground lg:block">
            {SECTION_TITLES[activeSection]}
          </h1>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Global search"
            title="Search all chats"
            onClick={() => setSearchOpen(true)}
            className="size-10 rounded-full text-foreground/80 md:size-9"
          >
            <Search className="size-4.5" aria-hidden="true" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="New conversation"
                className="size-10 rounded-full text-foreground/80 md:size-9 lg:bg-accent/70 lg:text-primary lg:hover:bg-accent"
              >
                <Plus className="size-5 lg:hidden" aria-hidden="true" />
                <SquarePen className="hidden size-4.5 lg:block" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>Direct Messaging</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setNewChatOpen(true)}>
                <MessageSquarePlus className="size-4 text-primary" aria-hidden="true" />
                New chat
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNewSecretOpen(true)}>
                <Lock className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                New Secret Chat (E2EE)
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  void apiFetch<ConversationDTO>('/api/conversations/self', { method: 'POST' })
                    .then((conv) => {
                      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
                      router.push(`/chat/${conv.id}`);
                    })
                    .catch(() => toast.error('Could not open Message Yourself'));
                }}
              >
                <Star className="size-4 text-primary" aria-hidden="true" />
                Message Yourself
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Groups &amp; Broadcasts</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setNewGroupOpen(true)}>
                <Users className="size-4 text-primary" aria-hidden="true" />
                New group
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setBroadcastOpen(true)}>
                <Megaphone className="size-4 text-primary" aria-hidden="true" />
                Broadcast lists
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNewChannelOpen(true)}>
                <Megaphone className="size-4 text-primary" aria-hidden="true" />
                New channel
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNewCommunityOpen(true)}>
                <Building2 className="size-4 text-primary" aria-hidden="true" />
                New community
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Quick Tools</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setNewRoomOpen(true)}>
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                Instant Room
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNearbyOpen(true)}>
                <Radio className="size-4 text-primary" aria-hidden="true" />
                Nearby Drop (Offline)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Account and settings"
                className="size-10 rounded-full text-foreground/80 md:size-9"
              >
                <MoreVertical className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {user ? (
                <>
                  <DropdownMenuLabel className="font-normal">
                    <p className="truncate text-sm font-medium text-foreground">{user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.phone || user.email}
                    </p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              <DropdownMenuItem onSelect={() => setProfileOpen(true)}>
                <UserCog className="size-4" aria-hidden="true" />
                Profile &amp; settings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setBackupOpen(true)}>
                <CloudUpload className="size-4" aria-hidden="true" />
                Chat Backup
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setStarredOpen(true)}>
                <Star className="size-4" aria-hidden="true" />
                Starred messages
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPlatformOpen(true)}>
                <LayoutGrid className="size-4" aria-hidden="true" />
                Apps, Bots &amp; Business
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Theme</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() => {
                  clearExplicitTheme();
                  setTheme('light');
                }}
              >
                <Sun className="size-4" aria-hidden="true" />
                <span className="flex-1">Light</span>
                {theme === 'light' ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  clearExplicitTheme();
                  setTheme('dark');
                }}
              >
                <Moon className="size-4" aria-hidden="true" />
                <span className="flex-1">Dark</span>
                {theme === 'dark' ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  clearExplicitTheme();
                  setTheme('system');
                }}
              >
                <Monitor className="size-4" aria-hidden="true" />
                <span className="flex-1">System</span>
                {theme === 'system' || !theme ? (
                  <Check className="size-4 text-primary" aria-hidden="true" />
                ) : null}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => void handleSignOut()}
                className="text-danger focus:text-danger"
              >
                <LogOut className="size-4" aria-hidden="true" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Search bar + Chats Filter Pills matching Executive reference designs */}
      {showSearchInput ? (
        <div className="shrink-0 px-3 pt-2.5 pb-1.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id="conversation-search"
              name="conversationSearch"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={
                activeSection === 'channels'
                  ? 'Search channels'
                  : activeSection === 'communities'
                    ? 'Search communities'
                    : 'Search chats'
              }
              aria-label="Search conversations"
              className="h-9 w-full rounded-full border border-border bg-muted/75 pr-16 pl-9 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:bg-card focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/40"
            />
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open global search"
              className="hidden items-center rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline-flex absolute top-1/2 right-2.5 -translate-y-1/2"
            >
              Ctrl K
            </button>
          </div>

          {activeSection === 'chats' ? (
            <div className="mt-2.5 flex items-center gap-1.5">
              <div
                className="relay-scroll relay-chip-fade flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5 pr-5"
                role="group"
                aria-label="Chat filters"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowArchived(false);
                    setChatChip('all');
                  }}
                  className={cn(
                    'shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                    chatChip === 'all' && !showArchived
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowArchived(false);
                    setChatChip('unread');
                  }}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors tabular-nums',
                    chatChip === 'unread' && !showArchived
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span>Unread</span>
                  {totalUnreadChats > 0 ? (
                    <span
                      className={cn(
                        'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none',
                        chatChip === 'unread' && !showArchived
                          ? 'bg-primary-foreground text-primary'
                          : 'bg-[var(--badge-bg)] text-[var(--badge-fg)]',
                      )}
                    >
                      {totalUnreadChats}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowArchived(false);
                    setChatChip('favorites');
                  }}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                    chatChip === 'favorites' && !showArchived
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Star className="size-3" aria-hidden="true" />
                  <span>Favorites</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowArchived(false);
                    setChatChip('groups');
                  }}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                    chatChip === 'groups' && !showArchived
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Users className="size-3" aria-hidden="true" />
                  <span>Groups</span>
                </button>
                {folders.map((folder) => {
                  const chipKey = `folder:${folder}` as const;
                  const active = chatChip === chipKey && !showArchived;
                  return (
                    <button
                      key={folder}
                      type="button"
                      onClick={() => {
                        setShowArchived(false);
                        setChatChip(chipKey);
                      }}
                      className={cn(
                        'shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {folder}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                aria-label="Manage folders"
                title="Manage folders"
                onClick={() => setFoldersOpen(true)}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <FolderPlus className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeSection === 'chats' ? <StoriesBar /> : null}

      <nav
        aria-label="Conversations"
        className="relay-scroll min-h-0 flex-1 overflow-y-auto pb-20 lg:pb-4"
      >
        {activeSection === 'calls' ? (
          <CallsPanel />
        ) : activeSection === 'communities' ? (
          <CommunitiesSidebar search={filter} onCreate={() => setNewCommunityOpen(true)} />
        ) : activeSection === 'channels' ? (
          <ChannelsSidebar search={filter} onCreate={() => setNewChannelOpen(true)} />
        ) : activeSection === 'updates' ? (
          <UpdatesPanel search={filter} onCreateChannel={() => setNewChannelOpen(true)} />
        ) : activeSection === 'apps' ? (
          <AppsPanel onOpenStudio={() => setPlatformOpen(true)} />
        ) : activeSection === 'saved' ? (
          <SavedMessagesPanel />
        ) : activeSection === 'settings' ? (
          <SettingsPanel
            onOpenProfileDialog={() => setProfileOpen(true)}
            onOpenBackupDialog={() => setBackupOpen(true)}
            onSignOut={() => void handleSignOut()}
          />
        ) : activeSection === 'profile' ? (
          <ProfilePanel onEditProfile={() => setProfileOpen(true)} />
        ) : isLoading ? (
          <div className="space-y-1 px-3 py-2" aria-label="Loading conversations">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex h-16 items-center gap-3 px-1">
                <div className="size-10 shrink-0 animate-pulse rounded-full bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-2.5 w-1/2 animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="text-sm text-muted-foreground">Could not load conversations.</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="px-6 py-12 text-center">
            {filter.trim() || chatChip !== 'all' ? (
              <p className="text-sm text-muted-foreground">
                No matching conversations found.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">No conversations yet.</p>
                <Button size="sm" onClick={() => setNewChatOpen(true)}>
                  <MessageSquarePlus className="size-4" aria-hidden="true" />
                  New chat
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="py-1">
            {archivedConversations.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="mx-2 mb-1 flex w-[calc(100%-1rem)] items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
              >
                <span className="flex items-center gap-2">
                  <Archive className="size-4 text-primary" aria-hidden="true" />
                  {showArchived ? 'Back to active chats' : `Archived (${archivedConversations.length})`}
                </span>
                {showArchived ? (
                  <ChevronDown className="size-4" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-4" aria-hidden="true" />
                )}
              </button>
            ) : null}
            <ul>
              {filteredConversations.map((conv) => (
                <li key={conv.id}>
                  <ConversationRow
                    conversation={conv}
                    meId={meId}
                    isActive={conv.id === activeId}
                    folders={folders}
                    onMetaUpdate={handleMetaUpdate}
                    onDeleteChat={handleDeleteChatFromList}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>

      {/* Floating emerald FAB matching Image 1 */}
      {(activeSection === 'chats' ||
        activeSection === 'calls' ||
        activeSection === 'communities' ||
        activeSection === 'channels') ? (
        <button
          type="button"
          onClick={handleFabClick}
          aria-label={activeSection === 'calls' ? 'Start new call or chat' : 'Add contact or start chat'}
          className="fixed right-5 bottom-20 z-20 flex size-13 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 hover:bg-primary-hover active:scale-95 lg:hidden"
        >
          {activeSection === 'calls' ? (
            <Phone className="size-5" aria-hidden="true" />
          ) : (
            <SquarePen className="size-5" aria-hidden="true" />
          )}
        </button>
      ) : null}

      {/* Mobile bottom 5-tab bar matching reference Image 7 */}
      <div
        aria-label="Mobile navigation"
        className="grid shrink-0 grid-cols-5 border-t border-border bg-card px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden"
      >
        {([
          { id: 'chats', label: 'Chats', icon: MessageCircle },
          { id: 'calls', label: 'Calls', icon: Phone },
          { id: 'communities', label: 'Communities', icon: Users },
          { id: 'apps', label: 'Apps', icon: LayoutGrid },
          { id: 'profile', label: 'Profile', icon: User },
        ] as const).map(({ id, label, icon: Icon }) => {
          const active =
            activeSection === id ||
            (id === 'chats' && activeSection === 'updates') ||
            (id === 'communities' && activeSection === 'channels') ||
            (id === 'profile' && (activeSection === 'settings' || activeSection === 'saved'));
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveSection(id)}
              className="flex flex-col items-center gap-0.5 py-1"
            >
              <span
                className={cn(
                  'relative flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                  active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-4.5" aria-hidden="true" />
                {id === 'chats' && totalUnreadCount > 0 ? (
                  <span className="absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--badge-bg)] px-1 text-[9px] font-bold leading-none text-[var(--badge-fg)] ring-1 ring-card tabular-nums">
                    {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  'text-[10px] font-semibold',
                  active ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>

      <NewChatDialog open={newChatOpen} onOpenChange={setNewChatOpen} />
      {newSecretOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Start E2EE Secret Chat"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-border bg-card p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Lock className="size-4 text-emerald-500" />
                Start Secret Chat (E2EE)
              </h2>
              <Button variant="ghost" size="sm" onClick={() => setNewSecretOpen(false)}>
                Close
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Choose a contact to start a ciphertext-only ECDH + AES-256-GCM conversation.
            </p>
            <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {(conversations ?? [])
                .filter((c) => c.type === 'direct' && !c.isSecretChat)
                .map((c) => {
                  const peer = getOtherMember(c, meId);
                  if (!peer || peer.user.isBot) return null;
                  return (
                    <li key={peer.user.id}>
                      <button
                        type="button"
                        onClick={() => {
                          void apiFetch<ConversationDTO>('/api/conversations/secret', {
                            method: 'POST',
                            body: JSON.stringify({ userId: peer.user.id }),
                          }).then((conv) => {
                            void queryClient.invalidateQueries({ queryKey: ['conversations'] });
                            setNewSecretOpen(false);
                            router.push(`/chat/${conv.id}`);
                          });
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-accent"
                      >
                        <ChatAvatar name={peer.user.name} seed={peer.user.id} avatarUrl={peer.user.avatarUrl} size="sm" />
                        <span className="truncate font-medium">{peer.user.name}</span>
                      </button>
                    </li>
                  );
                })}
            </ul>
          </div>
        </div>
      ) : null}
      <GlobalSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      <BroadcastListDialog open={broadcastOpen} onOpenChange={setBroadcastOpen} />
      <NewGroupDialog open={newGroupOpen} onOpenChange={setNewGroupOpen} />
      <CreateRoomDialog open={newRoomOpen} onOpenChange={setNewRoomOpen} />
      <CreateChannelDialog
        open={newChannelOpen}
        onOpenChange={setNewChannelOpen}
        onCreated={(ch: ChannelDTO) => {
          void queryClient.invalidateQueries({ queryKey: ['channels'] });
          setActiveSection('channels');
          router.push(`/channels/${ch.id}`);
        }}
      />
      <CreateCommunityDialog
        open={newCommunityOpen}
        onOpenChange={setNewCommunityOpen}
        onCreated={(comm: CommunityDTO) => {
          void queryClient.invalidateQueries({ queryKey: ['communities'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          setActiveSection('communities');
          router.push(`/communities/${comm.id}`);
        }}
      />
      <ProfileSettingsDialog open={profileOpen} onOpenChange={setProfileOpen} />
      <BackupDialog open={backupOpen} onOpenChange={setBackupOpen} />
      <StarredMessagesDialog open={starredOpen} onOpenChange={setStarredOpen} />
      <PlatformHubDialog open={platformOpen} onOpenChange={setPlatformOpen} />
      <NearbyDropDialog open={nearbyOpen} onOpenChange={setNearbyOpen} />
      <Dialog open={foldersOpen} onOpenChange={setFoldersOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Chat folders</DialogTitle>
            <DialogDescription>Organize conversations into custom tabs.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <ul className="flex flex-wrap gap-1.5">
              {folders.map((folder) => (
                <li
                  key={folder}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium"
                >
                  <span>{folder}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${folder}`}
                    onClick={() => void handleSaveFolders(folders.filter((f) => f !== folder))}
                    className="text-muted-foreground hover:text-danger"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const name = newFolderName.trim();
                if (!name) return;
                if (folders.length >= 10) {
                  toast.error('Maximum 10 folders');
                  return;
                }
                setNewFolderName('');
                void handleSaveFolders([...folders, name]);
              }}
              className="flex gap-2"
            >
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                maxLength={24}
                placeholder="New folder (e.g. College)"
                className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
              />
              <Button type="submit" size="sm" disabled={!newFolderName.trim()}>
                Add
              </Button>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
