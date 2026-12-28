'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import type { ChannelDTO, CommunityDTO, ConversationDTO } from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  Building2,
  Check,
  LayoutGrid,
  Lock,
  LogOut,
  Megaphone,
  MessageSquarePlus,
  Monitor,
  Moon,
  MoreVertical,
  Plus,
  Search,
  Sparkles,
  Star,
  Sun,
  UserCog,
  Users,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ChannelsSidebar } from '@/features/channels/ChannelsSidebar';
import { CreateChannelDialog } from '@/features/channels/CreateChannelDialog';
import { CommunitiesSidebar } from '@/features/communities/CommunitiesSidebar';
import { CreateCommunityDialog } from '@/features/communities/CreateCommunityDialog';
import { CreateRoomDialog } from '@/features/rooms/CreateRoomDialog';
import { PlatformHubDialog } from '@/features/platform/PlatformHubDialog';
import { StoriesBar } from '@/features/stories/StoriesBar';
import { apiFetch } from '@/lib/api';
import { disconnectSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import {
  formatListTime,
  formatTypingText,
  getConversationTitle,
  getOtherMember,
  getSenderName,
} from './format';
import { StatusTicks } from './MessageBubble';
import { NewChatDialog } from './NewChatDialog';
import { NewGroupDialog } from './NewGroupDialog';
import { ProfileSettingsDialog } from './ProfileSettingsDialog';
import { StarredMessagesDialog } from './StarredMessagesDialog';
import { messageStatus } from './ticks';
import { useConversations } from './useConversations';
import { useTypingStore } from './useTypingStore';

const CONTENT_PREVIEW_TYPES = new Set([
  'text',
  'image',
  'video',
  'file',
  'audio',
  'poll',
  'event',
  'location',
  'contact',
  'sticker',
]);

function ConversationRow({
  conversation,
  meId,
  isActive,
}: {
  conversation: ConversationDTO;
  meId: string;
  isActive: boolean;
}) {
  const typingUserIds = useTypingStore((s) => s.typingByConv[conversation.id]);
  const isGroup = conversation.type === 'group';
  const other = isGroup ? null : getOtherMember(conversation, meId);
  const title = getConversationTitle(conversation, meId);
  const typingLabel = typingUserIds ? formatTypingText(typingUserIds, conversation, meId) : null;

  const last = conversation.lastMessage;
  const isOwnLast =
    last !== null && CONTENT_PREVIEW_TYPES.has(last.type) && last.senderId === meId;
  const status = isOwnLast && last && !last.deletedAt ? messageStatus(last, conversation, meId) : null;

  let previewText = 'No messages yet';
  let previewIsSystem = false;
  if (last) {
    let body = last.text;
    if (last.deletedAt) {
      body = 'Message deleted';
      previewIsSystem = true;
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
    <Link
      href={`/chat/${conversation.id}`}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'flex min-h-16 items-center gap-3 px-3 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
        isActive ? 'bg-accent' : 'hover:bg-accent/60',
      )}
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
              conversation.unreadCount > 0 ? 'font-medium text-primary' : 'text-muted-foreground',
            )}
          >
            {formatListTime(timestamp)}
          </time>
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            {typingLabel ? (
              <span className="truncate text-xs font-medium text-primary">{typingLabel}</span>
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

          {conversation.unreadCount > 0 ? (
            <span
              aria-label={`${conversation.unreadCount} unread`}
              className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[0.6875rem] font-semibold leading-none text-primary-foreground tabular-nums"
            >
              {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
            </span>
          ) : conversation.markedUnread ? (
            <span
              aria-label="Marked unread"
              className="size-2.5 shrink-0 rounded-full bg-primary"
            />
          ) : null}
        </div>
      </div>
    </Link>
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

  const defaultTab: 'chats' | 'channels' | 'communities' = pathname?.startsWith('/channels')
    ? 'channels'
    : pathname?.startsWith('/communities')
      ? 'communities'
      : 'chats';
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'channels' | 'communities'>(defaultTab);
  const [filter, setFilter] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newSecretOpen, setNewSecretOpen] = useState(false);
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newCommunityOpen, setNewCommunityOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [starredOpen, setStarredOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);

  const { data: conversations, isLoading, isError, refetch } = useConversations();

  const activeId = typeof params?.id === 'string' ? params.id : null;
  const meId = user?.id ?? '';

  const filteredConversations = useMemo(() => {
    const list = conversations ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((conv) => {
      const title = getConversationTitle(conv, meId).toLowerCase();
      const lastText = conv.lastMessage?.text.toLowerCase() ?? '';
      return title.includes(q) || lastText.includes(q);
    });
  }, [conversations, filter, meId]);

  const handleSignOut = async () => {
    if (!tabScopedDemo) {
      await apiFetch('/api/auth/logout', { method: 'POST', skipAuthRefresh: true }).catch(
        () => undefined,
      );
    }
    disconnectSocket();
    useTypingStore.getState().clearAll();
    queryClient.clear();
    clearAuth();
    router.replace('/login');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <Link
          href="/chat"
          className="flex min-w-0 items-center gap-2.5 rounded-lg py-1 pr-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {user ? (
            <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="sm" />
          ) : null}
          <BrandMark size="sm" />
        </Link>

        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="New conversation"
                className="size-11 md:size-9"
              >
                <Plus className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setNewChatOpen(true)}>
                <MessageSquarePlus className="size-4 text-primary" aria-hidden="true" />
                New chat
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNewSecretOpen(true)}>
                <Lock className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                New Secret Chat (E2EE)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setNewGroupOpen(true)}>
                <Users className="size-4 text-primary" aria-hidden="true" />
                New group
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
              <DropdownMenuItem onSelect={() => setNewRoomOpen(true)}>
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                Instant Room
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Account and settings"
                className="size-11 md:size-9"
              >
                <MoreVertical className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {user ? (
                <>
                  <DropdownMenuLabel className="font-normal">
                    <p className="truncate text-sm font-medium text-foreground">{user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              <DropdownMenuItem onSelect={() => setProfileOpen(true)}>
                <UserCog className="size-4" aria-hidden="true" />
                Profile & settings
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
              <DropdownMenuItem onSelect={() => setTheme('light')}>
                <Sun className="size-4" aria-hidden="true" />
                <span className="flex-1">Light</span>
                {theme === 'light' ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme('dark')}>
                <Moon className="size-4" aria-hidden="true" />
                <span className="flex-1">Dark</span>
                {theme === 'dark' ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme('system')}>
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

      <div className="shrink-0 px-3 py-2.5">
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
              sidebarTab === 'channels'
                ? 'Search channels'
                : sidebarTab === 'communities'
                  ? 'Search communities'
                  : 'Search chats'
            }
            aria-label="Search conversations"
            className="h-10 w-full rounded-full border border-border bg-muted/75 pr-3.5 pl-9 text-base text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:bg-card focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/40 sm:h-9 sm:text-sm"
          />
        </div>

        <div
          role="tablist"
          aria-label="Relay sections"
          className="mt-2 grid grid-cols-3 gap-1 rounded-full bg-muted/70 p-0.5"
        >
          {(['chats', 'channels', 'communities'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={sidebarTab === t}
              onClick={() => setSidebarTab(t)}
              className={cn(
                'rounded-full px-2 py-1 text-xs font-medium capitalize transition-colors',
                sidebarTab === t
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {sidebarTab === 'chats' ? <StoriesBar /> : null}

      <nav aria-label="Conversations" className="relay-scroll min-h-0 flex-1 overflow-y-auto">
        {sidebarTab === 'channels' ? (
          <ChannelsSidebar search={filter} onCreate={() => setNewChannelOpen(true)} />
        ) : sidebarTab === 'communities' ? (
          <CommunitiesSidebar search={filter} onCreate={() => setNewCommunityOpen(true)} />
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
            {filter.trim() ? (
              <p className="text-sm text-muted-foreground">No chats match &ldquo;{filter}&rdquo;.</p>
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
          <ul className="divide-y divide-border/50">
            {filteredConversations.map((conv) => (
              <li key={conv.id}>
                <ConversationRow
                  conversation={conv}
                  meId={meId}
                  isActive={conv.id === activeId}
                />
              </li>
            ))}
          </ul>
        )}
      </nav>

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
      <NewGroupDialog open={newGroupOpen} onOpenChange={setNewGroupOpen} />
      <CreateRoomDialog open={newRoomOpen} onOpenChange={setNewRoomOpen} />
      <CreateChannelDialog
        open={newChannelOpen}
        onOpenChange={setNewChannelOpen}
        onCreated={(ch: ChannelDTO) => {
          void queryClient.invalidateQueries({ queryKey: ['channels'] });
          setSidebarTab('channels');
          router.push(`/channels/${ch.id}`);
        }}
      />
      <CreateCommunityDialog
        open={newCommunityOpen}
        onOpenChange={setNewCommunityOpen}
        onCreated={(comm: CommunityDTO) => {
          void queryClient.invalidateQueries({ queryKey: ['communities'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          setSidebarTab('communities');
          router.push(`/communities/${comm.id}`);
        }}
      />
      <ProfileSettingsDialog open={profileOpen} onOpenChange={setProfileOpen} />
      <StarredMessagesDialog open={starredOpen} onOpenChange={setStarredOpen} />
      <PlatformHubDialog open={platformOpen} onOpenChange={setPlatformOpen} />
    </div>
  );
}
