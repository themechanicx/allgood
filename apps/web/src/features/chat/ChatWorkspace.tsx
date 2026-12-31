'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ActiveCallDTO, CallKind, ContactCardDTO, ConversationDTO, MessageDTO, PublicUser } from '@chat/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, Forward, Loader2, Pin, Search, ShieldAlert, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCallStore } from '@/features/calls/useCallStore';
import { callManager } from '@/features/calls/webrtc';
import { encryptForPeer, ensureDeviceKeyRegistered } from '@/features/e2ee/e2eeStore';
import { SafetyNumberDialog } from '@/features/e2ee/SafetyNumberDialog';
import { BusinessStorefrontDrawer } from '@/features/platform/BusinessStorefrontDrawer';
import { RoomBanner } from '@/features/rooms/RoomBanner';
import { WallpaperPickerDialog } from '@/features/settings/WallpaperPickerDialog';
import { apiFetch } from '@/lib/api';
import { useChatLockStore } from '@/lib/chatLock';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import { CHAT_THEME_OPTIONS, usePreferencesStore, type ChatThemeId } from '@/stores/preferences';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChatAiBar } from './ChatAiBar';
import { ChatHeader } from './ChatHeader';
import { ChatLockGate } from './ChatLockGate';
import { ChatMediaGalleryDialog } from './ChatMediaGalleryDialog';
import { Composer } from './Composer';
import { formatTypingText, getConversationTitle, getOtherMember, getSenderName } from './format';
import { ForwardDialog } from './ForwardDialog';
import { GroupInfoSheet } from './GroupInfoSheet';
import { upsertMessageInPages, type MessagesInfiniteData } from './messageCache';
import { MessageList } from './MessageList';
import { flushDeliveredReceipts, isDocumentActive, shouldEmitReadReceipt } from './receipts';
import { ReportDialog } from './ReportDialog';
import {
  CONVERSATIONS_QUERY_KEY,
  getMessagesQueryKey,
  useClearChat,
  useConversations,
  useCreateDirectConversation,
  useDeleteChat,
  useMarkUnread,
  usePinMessage,
  useUpdateConversationMeta,
} from './useConversations';
import { useMessages } from './useMessages';
import { selectTypingUsers, useTypingStore } from './useTypingStore';

interface ChatWorkspaceProps {
  conversationId: string;
}

export function ChatWorkspace({ conversationId }: ChatWorkspaceProps) {
  const meId = useAuth((s) => s.user?.id ?? '');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null);
  const [editingMessage, setEditingMessage] = useState<MessageDTO | null>(null);
  const [forwardMessage, setForwardMessage] = useState<MessageDTO | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'user' | 'message' | 'conversation';
    targetId: string;
    label: string;
  } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MessageDTO[]>([]);
  const [jumpToId, setJumpToId] = useState<string | null>(null);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [disappearingOpen, setDisappearingOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [safetyBannerDismissed, setSafetyBannerDismissed] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'clear' | 'delete' | null>(null);
  const perChatTheme = usePreferencesStore((s) => s.perChatThemes[conversationId] ?? null);
  const setChatThemeForConversation = usePreferencesStore((s) => s.setChatThemeForConversation);
  const [remindTarget, setRemindTarget] = useState<MessageDTO | null>(null);
  const [remindCustom, setRemindCustom] = useState('');
  const activeCall = useCallStore((s) => s.activeCallsByConv[conversationId] ?? null);
  const unlockedConv = useChatLockStore((s) => Boolean(s.unlockedConvIds[conversationId]));

  const { data: conversations, isLoading: isLoadingConversations } = useConversations();
  const { data: savedContacts = [] } = useQuery<PublicUser[]>({
    queryKey: ['contacts'],
    queryFn: () => apiFetch<PublicUser[]>('/api/contacts'),
    enabled: Boolean(meId),
    staleTime: 60_000,
  });
  const pinMutation = usePinMessage(conversationId);
  const markUnreadMutation = useMarkUnread(conversationId);
  const metaMutation = useUpdateConversationMeta(conversationId);
  const clearMutation = useClearChat(conversationId);
  const deleteMutation = useDeleteChat(conversationId);
  const createDirectMutation = useCreateDirectConversation();

  const conversation = conversations?.find((conv) => conv.id === conversationId) ?? null;
  const isChatLocked = Boolean(conversation?.locked && !unlockedConv);

  const contacts = useMemo<ContactCardDTO[]>(() => {
    const map = new Map<string, ContactCardDTO>();
    for (const c of conversations ?? []) {
      if (c.type !== 'direct') continue;
      const other = getOtherMember(c, meId);
      if (!other || other.user.isBot || other.user.id === meId) continue;
      map.set(other.user.id, {
        userId: other.user.id,
        name: other.user.name,
        email: other.user.email || null,
        avatarUrl: other.user.avatarUrl,
      });
    }
    return Array.from(map.values());
  }, [conversations, meId]);

  const {
    messages,
    latestConfirmedId,
    hasMore,
    isLoading: isLoadingMessages,
    isError: isMessagesError,
    isFetchingOlder,
    refetch,
    loadOlder,
    sendMessage,
    sendRichMessage,
    editMessage,
    deleteMessage,
    deleteMessageForMe,
    reactMessage,
    votePoll,
    revealMessage,
    retryMessage,
  } = useMessages(conversationId, { enabled: !isChatLocked });

  const aiMessages = useMemo(
    () =>
      conversation
        ? messages
            .filter((m) => !m.deletedAt && m.type === 'text' && m.text.trim())
            .map((m) => ({
              senderName: getSenderName(m.senderId, conversation),
              text: m.text,
              isOwn: m.senderId === meId,
            }))
        : [],
    [conversation, messages, meId],
  );

  const typingUserIds = useTypingStore(selectTypingUsers(conversationId));
  const modesByKey = useTypingStore((s) => s.modesByKey);
  const typingLabel = conversation
    ? formatTypingText(typingUserIds, conversation, meId, modesByKey)
    : null;

  useEffect(() => {
    setGroupInfoOpen(false);
    setReplyTo(null);
    setEditingMessage(null);
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults([]);
    setJumpToId(null);
    setGalleryOpen(false);
    setDisappearingOpen(false);
    setSelectMode(false);
    setSelectedIds(new Set());
    try {
      setSafetyBannerDismissed(
        typeof window !== 'undefined' &&
          window.sessionStorage.getItem(`relay:safety-dismissed:${conversationId}`) === '1',
      );
    } catch {
      setSafetyBannerDismissed(false);
    }
    if (meId) {
      void ensureDeviceKeyRegistered(meId).catch(() => undefined);
    }
    apiFetch<{ call: ActiveCallDTO | null }>(`/api/calls/active/${encodeURIComponent(conversationId)}`)
      .then((res) => useCallStore.getState().setConversationActiveCall(conversationId, res.call))
      .catch(() => useCallStore.getState().setConversationActiveCall(conversationId, null));
  }, [conversationId, meId]);

  useEffect(() => {
    if (!searchOpen || !searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ messages: MessageDTO[] }>(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages?q=${encodeURIComponent(searchQuery.trim())}`,
      )
        .then((res) => setSearchResults(res.messages))
        .catch(() => setSearchResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [conversationId, searchOpen, searchQuery]);

  useEffect(() => {
    if (!meId || isChatLocked || messages.length === 0) return;
    flushDeliveredReceipts(getSocket(), conversationId, messages, meId);
  }, [conversationId, isChatLocked, meId, messages]);

  useEffect(() => {
    if (!meId || isChatLocked || !conversation || !latestConfirmedId) return;
    if (!isDocumentActive()) return;
    if (!shouldEmitReadReceipt(conversation, meId, latestConfirmedId)) return;

    const socket = getSocket();
    if (!socket.connected) return;
    socket.emit('message:read', { conversationId, messageId: latestConfirmedId });
  }, [conversation, conversationId, isChatLocked, latestConfirmedId, meId]);

  const handleToggleStar = async (messageId: string, nextStarred: boolean) => {
    try {
      await apiFetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/star`,
        { method: nextStarred ? 'POST' : 'DELETE' },
      );
      const target = messages.find((m) => m.id === messageId);
      if (target) {
        queryClient.setQueryData<MessagesInfiniteData>(getMessagesQueryKey(conversationId), (prev) =>
          upsertMessageInPages(prev, { ...target, starredByMe: nextStarred }).data,
        );
      }
      toast.success(nextStarred ? 'Message starred' : 'Star removed');
    } catch {
      toast.error('Could not update star');
    }
  };

  const handlePin = (messageId: string | null) => {
    pinMutation.mutate(messageId, {
      onSuccess: () => toast.success(messageId ? 'Message pinned' : 'Unpinned'),
      onError: () => toast.error('Could not update pin'),
    });
  };

  const handleStartCall = (kind: CallKind) => {
    void callManager.startCall(conversationId, kind);
  };

  const handleMarkUnread = () => {
    markUnreadMutation.mutate(true, {
      onSuccess: () => {
        toast.success('Marked as unread');
        router.push('/chat');
      },
      onError: () => toast.error('Could not mark as unread'),
    });
  };

  const handleToggleBlock = async () => {
    if (!conversation || conversation.type !== 'direct') return;
    const other = getOtherMember(conversation, meId);
    if (!other) return;
    const unblock = Boolean(conversation.blockedByMe);
    try {
      await apiFetch(`/api/users/me/blocks/${encodeURIComponent(other.user.id)}`, {
        method: unblock ? 'DELETE' : 'POST',
      });
      await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      toast.success(unblock ? `Unblocked ${other.user.name}` : `Blocked ${other.user.name}`);
    } catch {
      toast.error('Could not update block status');
    }
  };

  const handleTogglePinChat = () => {
    if (!conversation) return;
    const nextPinned = !conversation.pinnedAt;
    metaMutation.mutate(
      { pinned: nextPinned },
      {
        onSuccess: () => toast.success(nextPinned ? 'Chat pinned' : 'Chat unpinned'),
        onError: () => toast.error('Could not update pin'),
      },
    );
  };

  const handleToggleArchiveChat = () => {
    if (!conversation) return;
    const nextArchived = !conversation.archived;
    metaMutation.mutate(
      { archived: nextArchived },
      {
        onSuccess: () => {
          toast.success(nextArchived ? 'Chat archived' : 'Chat unarchived');
          if (nextArchived) router.push('/chat');
        },
        onError: () => toast.error('Could not update archive'),
      },
    );
  };

  const handleToggleLockChat = () => {
    if (!conversation) return;
    const nextLocked = !conversation.locked;
    metaMutation.mutate(
      { locked: nextLocked },
      {
        onSuccess: () => {
          if (nextLocked) {
            useChatLockStore.getState().lockConversation(conversationId);
          }
          toast.success(nextLocked ? 'Chat locked' : 'Chat unlocked');
        },
        onError: () => toast.error('Could not update chat lock'),
      },
    );
  };

  const handleConfirmChatAction = () => {
    if (confirmAction === 'clear') {
      clearMutation.mutate(undefined, {
        onSuccess: () => {
          setConfirmAction(null);
          toast.success('Chat history cleared for you');
        },
        onError: () => toast.error('Could not clear chat'),
      });
    } else if (confirmAction === 'delete') {
      deleteMutation.mutate(undefined, {
        onSuccess: () => {
          setConfirmAction(null);
          toast.success('Chat deleted');
          router.replace('/chat');
        },
        onError: () => toast.error('Could not delete chat'),
      });
    }
  };

  const handleScheduleReminder = async (remindAtIso: string) => {
    if (!remindTarget) return;
    try {
      await apiFetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(remindTarget.id)}/remind`,
        {
          method: 'POST',
          body: JSON.stringify({ remindAt: remindAtIso }),
        },
      );
      setRemindTarget(null);
      setRemindCustom('');
      toast.success('Reminder saved — we’ll alert you when it’s due');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not set reminder');
    }
  };

  const handleMessageContact = async (targetUserId: string) => {
    try {
      const conv = await createDirectMutation.mutateAsync({ userId: targetUserId });
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open chat');
    }
  };

  const handleToggleMuteChat = () => {
    if (!conversation) return;
    const isMuted = Boolean(
      conversation.mutedUntil && new Date(conversation.mutedUntil).getTime() > Date.now(),
    );
    const mutedUntil = isMuted
      ? null
      : new Date(Date.now() + 8 * 3600_000).toISOString();
    metaMutation.mutate(
      { mutedUntil },
      {
        onSuccess: () => toast.success(isMuted ? 'Notifications unmuted' : 'Muted for 8 hours'),
        onError: () => toast.error('Could not update mute setting'),
      },
    );
  };

  const handleToggleFavoriteChat = () => {
    if (!conversation) return;
    const nextFav = !conversation.favorite;
    metaMutation.mutate(
      { favorite: nextFav },
      {
        onSuccess: () => toast.success(nextFav ? 'Added to favorites' : 'Removed from favorites'),
        onError: () => toast.error('Could not update favorite'),
      },
    );
  };

  const handleSetDisappearingTimer = async (ttlSeconds: 0 | 86400 | 604800 | 7776000) => {
    try {
      const updated = await apiFetch<ConversationDTO>(
        `/api/conversations/${encodeURIComponent(conversationId)}/disappearing`,
        {
          method: 'PATCH',
          body: JSON.stringify({ ttlSeconds }),
        },
      );
      queryClient.setQueryData<ConversationDTO[]>(CONVERSATIONS_QUERY_KEY, (prev) =>
        prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated],
      );
      setDisappearingOpen(false);
      toast.success(ttlSeconds === 0 ? 'Disappearing messages turned off' : 'Disappearing timer updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update disappearing timer');
    }
  };

  const handleExportChat = () => {
    if (!conversation) return;
    const lines = messages
      .filter((m) => !m.deletedAt)
      .map((m) => {
        const ts = new Date(m.createdAt).toLocaleString();
        const sender = getSenderName(m.senderId, conversation);
        const body = m.text || m.attachment?.name || `[${m.type}]`;
        return `[${ts}] ${sender}: ${body}`;
      });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `allgood-${getConversationTitle(conversation, meId).replace(/[^a-z0-9-_]+/gi, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
    toast.success('Chat exported as .txt');
  };

  const handleReplyPrivately = async (msg: MessageDTO) => {
    if (!msg.senderId) return;
    try {
      const conv = await createDirectMutation.mutateAsync({ userId: msg.senderId });
      const quote = msg.text ? `> "${msg.text.slice(0, 80)}"\n` : '';
      if (quote) {
        try {
          window.localStorage.setItem(`relay:draft:${conv.id}`, quote);
        } catch {
          // Ignore storage error.
        }
      }
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open private chat');
    }
  };

  const handleToggleSelectMsg = (messageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  };

  const handleBulkCopy = () => {
    const picked = messages
      .filter((m) => selectedIds.has(m.id) && m.text)
      .map((m) => m.text)
      .join('\n');
    if (!picked) return;
    void navigator.clipboard
      ?.writeText(picked)
      .then(() => toast.success('Copied selected messages'))
      .catch(() => toast.error('Could not copy'));
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleBulkStar = async () => {
    const ids = Array.from(selectedIds);
    await Promise.allSettled(ids.map((id) => handleToggleStar(id, true)));
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleBulkDeleteForMe = async () => {
    const ids = Array.from(selectedIds);
    await Promise.allSettled(ids.map((id) => deleteMessageForMe(id)));
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleToggleHighlightsOnly = () => {
    const nextMode = conversation?.notifyMode === 'highlights' ? 'all' : 'highlights';
    metaMutation.mutate(
      { notifyMode: nextMode },
      {
        onSuccess: () =>
          toast.success(
            nextMode === 'highlights'
              ? 'Highlights only (@mentions & replies)'
              : 'All group notifications enabled',
          ),
      },
    );
  };

  const handleToggleMediaVisibility = () => {
    const nextVis = conversation?.mediaVisibility === 'no' ? 'yes' : 'no';
    metaMutation.mutate(
      { mediaVisibility: nextVis },
      {
        onSuccess: () =>
          toast.success(
            nextVis === 'no'
              ? 'Media previews hidden by default'
              : 'Media previews visible',
          ),
      },
    );
  };

  const handleExportChatHtml = () => {
    if (!conversation) return;
    const title = getConversationTitle(conversation, meId);
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const rows = messages
      .filter((m) => !m.deletedAt)
      .map((m) => {
        const who = esc(getSenderName(m.senderId, conversation));
        const ts = esc(new Date(m.createdAt).toLocaleString());
        const body = esc(m.text || m.attachment?.name || m.type);
        const cls = m.senderId === meId ? 'out' : 'in';
        return `<div class="msg ${cls}"><div class="meta"><b>${who}</b> · ${ts}</div><div>${body}</div></div>`;
      })
      .join('\n');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} — allgood? Export</title><style>body{font-family:system-ui,sans-serif;background:#e8f5ec;margin:0;padding:24px;color:#111}h1{color:#075e54}.msg{max-width:680px;margin:8px 0;padding:10px 14px;border-radius:12px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.08)}.msg.out{background:#dcf8c6;margin-left:auto}.meta{font-size:11px;color:#555;margin-bottom:4px}</style></head><body><h1>${esc(title)}</h1>${rows}</body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `allgood-${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success('HTML chat export downloaded');
  };

  const handleStartVoiceLounge = () => {
    void callManager.startCall(conversationId, 'audio', { lounge: true });
    toast.success('Voice lounge started — members can drop in without ringing');
  };

  const handleBulkForward = () => {
    const first = messages.find((m) => selectedIds.has(m.id) && !m.deletedAt && !m.viewOnce && !m.ephemeral);
    if (!first) {
      toast.info('Select a regular message to forward');
      return;
    }
    setForwardMessage(first);
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleAddContactQuick = async (userId: string) => {
    try {
      await apiFetch('/api/contacts', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      toast.success('Added to contacts');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add contact');
    }
  };

  if (!conversation) {
    if (isLoadingConversations) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-1 flex-col items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
        >
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
          <span>Loading conversation…</span>
        </div>
      );
    }

    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <p className="text-sm text-muted-foreground">
          This conversation is unavailable or you are no longer a member.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/chat">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to chats
          </Link>
        </Button>
      </div>
    );
  }

  if (conversation.locked && !unlockedConv) {
    return (
      <ChatLockGate
        userId={meId}
        conversationId={conversationId}
        conversationTitle={getConversationTitle(conversation, meId)}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {conversation.isEphemeralRoom && conversation.roomCode ? (
        <RoomBanner roomCode={conversation.roomCode} expiresAt={conversation.expiresAt ?? null} />
      ) : null}

      <ChatHeader
        conversation={conversation}
        meId={meId}
        typingLabel={typingLabel}
        activeCall={activeCall}
        onStartCall={handleStartCall}
        onToggleSearch={() => {
          setSearchOpen((v) => !v);
          setSearchQuery('');
          setSearchResults([]);
        }}
        onToggleAi={() => setAiOpen((v) => !v)}
        onMarkUnread={handleMarkUnread}
        onTogglePin={handleTogglePinChat}
        onToggleArchive={handleToggleArchiveChat}
        onToggleLock={handleToggleLockChat}
        onToggleMute={handleToggleMuteChat}
        onToggleFavorite={handleToggleFavoriteChat}
        onOpenMediaGallery={() => setGalleryOpen(true)}
        onSetDisappearing={() => setDisappearingOpen(true)}
        onToggleHighlightsOnly={handleToggleHighlightsOnly}
        onToggleMediaVisibility={handleToggleMediaVisibility}
        onOpenChatTheme={() => setThemePickerOpen(true)}
        onStartVoiceLounge={handleStartVoiceLounge}
        onStartSelect={() => {
          setSelectMode(true);
          setSelectedIds(new Set());
        }}
        onExportChat={handleExportChat}
        onExportChatHtml={handleExportChatHtml}
        onOpenWallpaper={() => setWallpaperOpen(true)}
        onClearChat={() => setConfirmAction('clear')}
        onDeleteChat={() => setConfirmAction('delete')}
        onToggleBlock={() => void handleToggleBlock()}
        onReport={() => {
          const other = conversation.type === 'direct' ? getOtherMember(conversation, meId) : null;
          setReportTarget({
            targetType: other ? 'user' : 'conversation',
            targetId: other ? other.user.id : conversation.id,
            label: other ? other.user.name : 'conversation',
          });
        }}
        onVerifySafety={() => setSafetyOpen(true)}
        onOpenStore={() => setStoreOpen(true)}
        onOpenGroupInfo={() => setGroupInfoOpen(true)}
      />

      {searchOpen ? (
        <div className="shrink-0 border-b border-border bg-card px-3 py-2 sm:px-4">
          <div className="flex items-center gap-2">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              id="in-chat-search"
              name="inChatSearch"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages in this chat…"
              autoFocus
              className="h-8 text-sm"
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSearchOpen(false)}
              aria-label="Close search"
              className="size-8 shrink-0"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
          {searchResults.length > 0 ? (
            <ul className="relay-scroll mt-2 max-h-40 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border bg-background">
              {searchResults.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setJumpToId(hit.id);
                      setSearchOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs hover:bg-accent"
                  >
                    <span className="line-clamp-1 text-foreground">
                      {hit.text || hit.attachment?.name || hit.poll?.question}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : searchQuery.trim() ? (
            <p className="mt-1.5 text-xs text-muted-foreground">No matches found.</p>
          ) : null}
        </div>
      ) : null}

      {aiOpen ? (
        <ChatAiBar
          messages={aiMessages}
          lastIncomingText={
            [...messages]
              .reverse()
              .find((m) => !m.deletedAt && m.type === 'text' && m.senderId !== meId)?.text ?? ''
          }
          onUseReply={(reply) => {
            if (!conversation.isSecretChat) {
              sendMessage(reply);
              setAiOpen(false);
            } else {
              toast.info('Smart reply copied — paste in secret chat');
              void navigator.clipboard?.writeText(reply).catch(() => undefined);
            }
          }}
          onClose={() => setAiOpen(false)}
        />
      ) : null}

      {conversation.pinnedMessage ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card/85 px-3 py-1.5 text-xs sm:px-4">
          <button
            type="button"
            onClick={() => setJumpToId(conversation.pinnedMessage!.id)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <Pin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-foreground">
              {conversation.pinnedMessage.text ||
                conversation.pinnedMessage.attachment?.name ||
                conversation.pinnedMessage.poll?.question ||
                'Pinned message'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handlePin(null)}
            aria-label="Unpin message"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {conversation.type === 'direct' && !safetyBannerDismissed ? (() => {
        const peer = getOtherMember(conversation, meId);
        const isUnknown =
          peer &&
          !peer.user.isBot &&
          !peer.user.isDemo &&
          !peer.user.isGuest &&
          !savedContacts.some((c) => c.id === peer.user.id);
        if (!isUnknown || !peer) return null;
        return (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-200">
              <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
              Not in your contacts — be careful sharing OTPs or personal details.
            </span>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleAddContactQuick(peer.user.id)}>
                Add contact
              </Button>
              <Button size="sm" variant="outline" className="h-7 text-[11px] text-danger" onClick={() => void handleToggleBlock()}>
                Block
              </Button>
              <button
                type="button"
                aria-label="Dismiss safety banner"
                onClick={() => {
                  setSafetyBannerDismissed(true);
                  try {
                    window.sessionStorage.setItem(`relay:safety-dismissed:${conversationId}`, '1');
                  } catch {
                    // Ignore storage error.
                  }
                }}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })() : null}

      {selectMode ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-2 text-xs">
          <span className="font-semibold text-foreground">{selectedIds.size} selected</span>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={selectedIds.size === 0} onClick={handleBulkCopy}>
              <Copy className="size-3.5" aria-hidden="true" />
              Copy
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={selectedIds.size === 0} onClick={handleBulkForward}>
              <Forward className="size-3.5" aria-hidden="true" />
              Forward
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={selectedIds.size === 0} onClick={() => void handleBulkStar()}>
              <Star className="size-3.5" aria-hidden="true" />
              Star
            </Button>
            <Button size="sm" variant="destructive" className="h-7 text-xs" disabled={selectedIds.size === 0} onClick={() => void handleBulkDeleteForMe()}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => {
                setSelectMode(false);
                setSelectedIds(new Set());
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <MessageList
        conversation={conversation}
        messages={messages}
        meId={meId}
        hasMore={hasMore}
        isLoading={isLoadingMessages}
        isError={isMessagesError}
        isFetchingOlder={isFetchingOlder}
        typingLabel={typingLabel}
        jumpToMessageId={jumpToId}
        onRetryLoad={() => void refetch()}
        onLoadOlder={loadOlder}
        onRetryMessage={retryMessage}
        onReply={(msg) => {
          setEditingMessage(null);
          setReplyTo(msg);
        }}
        onEdit={(msg) => {
          setReplyTo(null);
          setEditingMessage(msg);
        }}
        onDelete={deleteMessage}
        onDeleteForMe={(id) => void deleteMessageForMe(id)}
        onRemind={(msg) => setRemindTarget(msg)}
        onReact={reactMessage}
        onVotePoll={votePoll}
        onReveal={revealMessage}
        onPin={(id) => handlePin(id)}
        onToggleStar={(id, next) => void handleToggleStar(id, next)}
        onForward={(msg) => setForwardMessage(msg)}
        onReport={(msg) =>
          setReportTarget({
            targetType: 'message',
            targetId: msg.id,
            label: 'message',
          })
        }
        onMessageContact={(uid) => void handleMessageContact(uid)}
        onReplyPrivately={(msg) => void handleReplyPrivately(msg)}
        onCallBack={handleStartCall}
        selectMode={selectMode}
        selectedIds={selectedIds}
        onToggleSelect={handleToggleSelectMsg}
      />

      <Composer
        conversationId={conversationId}
        groupMembers={conversation.type === 'group' ? conversation.members.map((m) => m.user).filter((u) => u.id !== meId) : undefined}
        disabled={isLoadingMessages || isMessagesError}
        blockedByMe={Boolean(conversation.blockedByMe)}
        blockedByOther={Boolean(conversation.blockedByOther)}
        contacts={contacts}
        onUnblock={() => void handleToggleBlock()}
        replyTo={replyTo}
        editingMessage={editingMessage}
        onCancelReply={() => setReplyTo(null)}
        onCancelEdit={() => setEditingMessage(null)}
        onSaveEdit={editMessage}
        onSend={(text, opts) => {
          if (conversation.isSecretChat) {
            const other = getOtherMember(conversation, meId);
            if (!other) {
              toast.error('Recipient unavailable for encrypted chat');
              return false;
            }
            const clientId = crypto.randomUUID();
            void encryptForPeer({
              myUserId: meId,
              peerUserId: other.user.id,
              conversationId,
              clientId,
              plaintext: text,
            })
              .then((encryptedPayload) => {
                const socket = getSocket();
                socket.timeout(10_000).emit(
                  'message:send',
                  {
                    conversationId,
                    clientId,
                    type: 'text',
                    text: '',
                    encryptedPayload,
                    replyToId: opts?.replyToId,
                    silent: opts?.silent,
                  },
                  (err, ack) => {
                    if (err) {
                      toast.error('Encrypted send timed out');
                    } else if (!ack || !ack.ok) {
                      toast.error(`Encrypted send failed: ${ack?.error ?? 'Unknown error'}`);
                    } else {
                      queryClient.setQueryData<MessagesInfiniteData>(
                        getMessagesQueryKey(conversationId),
                        (old) => upsertMessageInPages(old, ack.message).data,
                      );
                    }
                  },
                );
              })
              .catch((err) =>
                toast.error(err instanceof Error ? err.message : 'Encryption failed'),
              );
            return true;
          }
          return sendMessage(text, opts);
        }}
        onSendRich={sendRichMessage}
      />

      {conversation.isSecretChat ? (() => {
        const other = getOtherMember(conversation, meId);
        return other ? (
          <SafetyNumberDialog
            open={safetyOpen}
            onOpenChange={setSafetyOpen}
            meId={meId}
            peerId={other.user.id}
            peerName={other.user.name}
          />
        ) : null;
      })() : null}

      {conversation.type === 'direct' ? (() => {
        const other = getOtherMember(conversation, meId);
        return other && !other.user.isBot ? (
          <BusinessStorefrontDrawer
            open={storeOpen}
            onOpenChange={setStoreOpen}
            businessUserId={other.user.id}
          />
        ) : null;
      })() : null}

      <ForwardDialog
        open={Boolean(forwardMessage)}
        onOpenChange={(open) => {
          if (!open) setForwardMessage(null);
        }}
        sourceConversationId={conversationId}
        message={forwardMessage}
        conversations={conversations ?? []}
        meId={meId}
      />

      <ReportDialog
        open={Boolean(reportTarget)}
        onOpenChange={(open) => {
          if (!open) setReportTarget(null);
        }}
        targetType={reportTarget?.targetType ?? 'message'}
        targetId={reportTarget?.targetId ?? ''}
        targetLabel={reportTarget?.label}
      />

      {conversation.type === 'group' ? (
        <GroupInfoSheet
          open={groupInfoOpen}
          onOpenChange={setGroupInfoOpen}
          conversation={conversation}
          meId={meId}
        />
      ) : null}

      <WallpaperPickerDialog
        open={wallpaperOpen}
        onOpenChange={setWallpaperOpen}
        conversationId={conversationId}
      />

      <Dialog open={themePickerOpen} onOpenChange={setThemePickerOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Chat bubble theme</DialogTitle>
            <DialogDescription>Override outgoing bubble color for this chat only.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Button
              size="sm"
              variant={perChatTheme === null ? 'default' : 'outline'}
              onClick={() => {
                setChatThemeForConversation(conversationId, null);
                setThemePickerOpen(false);
                toast.success('Using global theme');
              }}
            >
              Use global theme
            </Button>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {CHAT_THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.label}
                  aria-label={`Set theme ${t.label}`}
                  onClick={() => {
                    setChatThemeForConversation(conversationId, t.id as ChatThemeId);
                    setThemePickerOpen(false);
                    toast.success(`Chat theme: ${t.label}`);
                  }}
                  style={{ backgroundColor: t.swatch }}
                  className="size-9 rounded-full border-2 border-white shadow-sm ring-1 ring-border transition-transform hover:scale-110"
                />
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ChatMediaGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        conversationId={conversationId}
        conversationTitle={getConversationTitle(conversation, meId)}
      />

      <Dialog open={disappearingOpen} onOpenChange={setDisappearingOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Disappearing messages</DialogTitle>
            <DialogDescription>New messages in this chat will automatically delete after the timer.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {([
              { label: 'Off', value: 0 },
              { label: '24 hours', value: 86400 },
              { label: '7 days', value: 604800 },
              { label: '90 days', value: 7776000 },
            ] as const).map((opt) => (
              <Button
                key={opt.value}
                variant={
                  (conversation.disappearingTtlSec ?? 0) === opt.value ? 'default' : 'outline'
                }
                size="sm"
                onClick={() => void handleSetDisappearingTimer(opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(confirmAction)} onOpenChange={(o) => { if (!o) setConfirmAction(null); }}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>{confirmAction === 'clear' ? 'Clear chat?' : 'Delete chat?'}</DialogTitle>
            <DialogDescription>
              {confirmAction === 'clear'
                ? 'This clears message history only for you. The other person keeps their copy.'
                : conversation.type === 'group'
                  ? 'You will leave this group and remove it from your chat list.'
                  : 'This hides and clears this chat from your list. The other person keeps their copy, and new messages will reopen it.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={clearMutation.isPending || deleteMutation.isPending}
              onClick={handleConfirmChatAction}
            >
              {confirmAction === 'clear' ? 'Clear chat' : 'Delete chat'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(remindTarget)} onOpenChange={(o) => { if (!o) setRemindTarget(null); }}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Remind me</DialogTitle>
            <DialogDescription>Pick when allgood? should send you a reminder alert.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleScheduleReminder(new Date(Date.now() + 15 * 60_000).toISOString())}
            >
              In 15 minutes
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleScheduleReminder(new Date(Date.now() + 60 * 60_000).toISOString())}
            >
              In 1 hour
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const tomorrow = new Date();
                tomorrow.setDate(tomorrow.getDate() + 1);
                tomorrow.setHours(9, 0, 0, 0);
                void handleScheduleReminder(tomorrow.toISOString());
              }}
            >
              Tomorrow · 9:00 AM
            </Button>
            <div className="flex gap-1.5 pt-1">
              <input
                type="datetime-local"
                value={remindCustom}
                onChange={(e) => setRemindCustom(e.target.value)}
                className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs"
              />
              <Button
                size="sm"
                disabled={!remindCustom}
                onClick={() => {
                  const parsed = new Date(remindCustom);
                  if (Number.isNaN(parsed.getTime())) {
                    toast.error('Enter a valid date and time');
                    return;
                  }
                  void handleScheduleReminder(parsed.toISOString());
                }}
              >
                Set
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
