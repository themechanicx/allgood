'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ActiveCallDTO, CallKind, ContactCardDTO, MessageDTO } from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Pin, Search, X } from 'lucide-react';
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
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'clear' | 'delete' | null>(null);
  const [remindTarget, setRemindTarget] = useState<MessageDTO | null>(null);
  const [remindCustom, setRemindCustom] = useState('');
  const activeCall = useCallStore((s) => s.activeCallsByConv[conversationId] ?? null);
  const unlockedConv = useChatLockStore((s) => Boolean(s.unlockedConvIds[conversationId]));

  const { data: conversations, isLoading: isLoadingConversations } = useConversations();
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
  const typingLabel = conversation ? formatTypingText(typingUserIds, conversation, meId) : null;

  useEffect(() => {
    setGroupInfoOpen(false);
    setReplyTo(null);
    setEditingMessage(null);
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults([]);
    setJumpToId(null);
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
        onCallBack={handleStartCall}
      />

      <Composer
        conversationId={conversationId}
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
            <DialogDescription>Pick when Relay should send you a reminder alert.</DialogDescription>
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
