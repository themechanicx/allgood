'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConversationDTO, MessageDTO } from '@chat/shared';
import { ArrowDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWallpaperStore } from '@/stores/wallpaper';
import { cn } from '@/lib/utils';
import { formatDateSeparator, getSenderName, isSameLocalDay } from './format';
import { MessageBubble } from './MessageBubble';
import { messageStatus, type LocalMessage } from './ticks';
import { TypingIndicator } from './TypingIndicator';

interface MessageListProps {
  conversation: ConversationDTO;
  messages: LocalMessage[];
  meId: string;
  hasMore: boolean;
  isLoading: boolean;
  isError: boolean;
  isFetchingOlder: boolean;
  typingLabel: string | null;
  onRetryLoad: () => void;
  onLoadOlder: () => Promise<void>;
  onRetryMessage: (clientId: string) => void;
  onReply?: (message: MessageDTO) => void;
  onEdit?: (message: MessageDTO) => void;
  onDelete?: (messageId: string) => void;
  onDeleteForMe?: (messageId: string) => void;
  onRemind?: (message: MessageDTO) => void;
  onReact?: (messageId: string, emoji: string) => void;
  onVotePoll?: (messageId: string, optionId: string) => void;
  onReveal?: (messageId: string) => void;
  onPin?: (messageId: string) => void;
  onToggleStar?: (messageId: string, nextStarred: boolean) => void;
  onForward?: (message: MessageDTO) => void;
  onReport?: (message: MessageDTO) => void;
  onMessageContact?: (userId: string) => void;
  onReplyPrivately?: (message: MessageDTO) => void;
  onCallBack?: (kind: 'audio' | 'video') => void;
  jumpToMessageId?: string | null;
  selectMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (messageId: string) => void;
}

const NEAR_BOTTOM_PX = 120;

export function MessageList({
  conversation,
  messages,
  meId,
  hasMore,
  isLoading,
  isError,
  isFetchingOlder,
  typingLabel,
  onRetryLoad,
  onLoadOlder,
  onRetryMessage,
  onReply,
  onEdit,
  onDelete,
  onDeleteForMe,
  onRemind,
  onReact,
  onVotePoll,
  onReveal,
  onPin,
  onToggleStar,
  onForward,
  onReport,
  onMessageContact,
  onReplyPrivately,
  onCallBack,
  jumpToMessageId,
  selectMode = false,
  selectedIds,
  onToggleSelect,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const isNearBottomRef = useRef(true);
  const hasScrolledInitialRef = useRef(false);
  const lastSeenNewestKeyRef = useRef<string | null>(null);
  const restoreScrollRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);

  const [showNewPill, setShowNewPill] = useState(false);
  const hydrateWallpaper = useWallpaperStore((s) => s.hydrate);
  const wallpaperClass = useWallpaperStore((s) => {
    const chosen = s.byConv[conversation.id] ?? s.globalWallpaper;
    return `relay-wp-${chosen}`;
  });

  useEffect(() => {
    hydrateWallpaper();
  }, [hydrateWallpaper]);

  // Reset scroll tracking when switching conversations.
  useEffect(() => {
    hasScrolledInitialRef.current = false;
    lastSeenNewestKeyRef.current = null;
    restoreScrollRef.current = null;
    isNearBottomRef.current = true;
    setShowNewPill(false);
  }, [conversation.id]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    if (behavior === 'auto') {
      el.scrollTop = el.scrollHeight;
    } else {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    isNearBottomRef.current = true;
    setShowNewPill(false);
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= NEAR_BOTTOM_PX;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowNewPill(false);
    }
  }, []);

  const handleLoadOlderClick = useCallback(async () => {
    const el = scrollRef.current;
    if (el) {
      restoreScrollRef.current = {
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    }
    await onLoadOlder();
  }, [onLoadOlder]);

  // Preserve viewport position when older messages are prepended.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const snapshot = restoreScrollRef.current;
    if (!el || !snapshot) return;
    const delta = el.scrollHeight - snapshot.scrollHeight;
    if (delta > 0) {
      el.scrollTop = snapshot.scrollTop + delta;
      restoreScrollRef.current = null;
    } else if (!isFetchingOlder) {
      restoreScrollRef.current = null;
    }
  }, [isFetchingOlder, messages.length]);

  // Initial scroll to bottom + smart follow for new incoming/outgoing messages.
  useEffect(() => {
    if (isLoading || messages.length === 0) return;

    const newest = messages[messages.length - 1]!;
    const newestKey = newest.clientId || newest.id;

    if (!hasScrolledInitialRef.current) {
      hasScrolledInitialRef.current = true;
      lastSeenNewestKeyRef.current = newestKey;
      scrollToBottom('auto');
      return;
    }

    if (newestKey === lastSeenNewestKeyRef.current) return;
    lastSeenNewestKeyRef.current = newestKey;

    if (newest.senderId === meId || isNearBottomRef.current) {
      scrollToBottom('smooth');
    } else {
      setShowNewPill(true);
    }
  }, [isLoading, meId, messages, scrollToBottom]);

  // Keep typing indicator visible when already near bottom.
  useEffect(() => {
    if (typingLabel && isNearBottomRef.current && hasScrolledInitialRef.current) {
      scrollToBottom('smooth');
    }
  }, [scrollToBottom, typingLabel]);

  const jumpToMessage = useCallback((messageId: string) => {
    const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(messageId) : messageId.replace(/[^a-zA-Z0-9_-]/g, '');
    const el = scrollRef.current?.querySelector(`[data-message-id="${safeId}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 600 });
    }
  }, []);

  useEffect(() => {
    if (jumpToMessageId) jumpToMessage(jumpToMessageId);
  }, [jumpToMessage, jumpToMessageId]);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-1 flex-col items-center justify-center gap-2 bg-background px-6 text-sm text-muted-foreground"
      >
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
        <span>Loading messages…</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-sm text-muted-foreground">Could not load messages for this chat.</p>
        <Button variant="outline" size="sm" onClick={onRetryLoad}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', wallpaperClass)}>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relay-scroll flex-1 overflow-y-auto px-3 py-4 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col">
          {hasMore ? (
            <div className="mb-3 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleLoadOlderClick()}
                disabled={isFetchingOlder}
                className="rounded-full"
              >
                {isFetchingOlder ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    Loading…
                  </>
                ) : (
                  'Load older messages'
                )}
              </Button>
            </div>
          ) : null}

          {messages.length === 0 ? (
            <div className="my-16 text-center">
              <p className="text-sm text-muted-foreground">
                No messages yet. Say hello to start the conversation.
              </p>
            </div>
          ) : (
            messages.map((msg, index) => {
              const prev = index > 0 ? messages[index - 1] : null;
              const next = index < messages.length - 1 ? messages[index + 1] : null;

              const showDateSeparator =
                !prev || !isSameLocalDay(prev.createdAt, msg.createdAt);

              const sameGroupAsPrev =
                !showDateSeparator &&
                prev !== null &&
                prev.type !== 'system' &&
                prev.type !== 'call' &&
                msg.type !== 'system' &&
                msg.type !== 'call' &&
                prev.senderId === msg.senderId;

              const sameGroupAsNext =
                next !== null &&
                isSameLocalDay(msg.createdAt, next.createdAt) &&
                next.type !== 'system' &&
                next.type !== 'call' &&
                msg.type !== 'system' &&
                msg.type !== 'call' &&
                next.senderId === msg.senderId;

              const isOwn = msg.senderId === meId;
              const showSenderName =
                conversation.type === 'group' &&
                !isOwn &&
                msg.type !== 'system' &&
                msg.type !== 'call' &&
                !sameGroupAsPrev;
              const senderName =
                conversation.type === 'group' && !isOwn
                  ? getSenderName(msg.senderId, conversation)
                  : undefined;
              const senderTag =
                conversation.type === 'group' && !isOwn
                  ? (conversation.members.find((m) => m.user.id === msg.senderId)?.customTag ??
                    undefined)
                  : undefined;

              const status = isOwn ? messageStatus(msg, conversation, meId) : undefined;

              return (
                <div
                  key={msg.clientId || msg.id}
                  className={cn(
                    index === 0 ? 'mt-0' : sameGroupAsPrev ? 'mt-0.5' : 'mt-2.5',
                  )}
                >
                  {showDateSeparator ? (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-full border border-border/70 bg-card px-3 py-1 text-[0.6875rem] font-medium text-muted-foreground shadow-2xs">
                        {formatDateSeparator(msg.createdAt)}
                      </span>
                    </div>
                  ) : null}

                  <MessageBubble
                    message={msg}
                    meId={meId}
                    isOwn={isOwn}
                    isGroup={conversation.type === 'group'}
                    senderName={senderName}
                    senderTag={senderTag}
                    hideMediaByDefault={conversation.mediaVisibility === 'no'}
                    showSenderName={showSenderName}
                    isLastInGroup={!sameGroupAsNext}
                    status={status}
                    onRetry={onRetryMessage}
                    onReply={onReply}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onDeleteForMe={onDeleteForMe}
                    onRemind={onRemind}
                    onReact={onReact}
                    onVotePoll={onVotePoll}
                    onReveal={onReveal}
                    onPin={onPin}
                    onToggleStar={onToggleStar}
                    onForward={onForward}
                    onReport={onReport}
                    onMessageContact={onMessageContact}
                    onReplyPrivately={onReplyPrivately}
                    onJumpTo={jumpToMessage}
                    onCallBack={onCallBack}
                    selectable={selectMode}
                    selected={Boolean(selectedIds?.has(msg.id))}
                    onToggleSelect={onToggleSelect}
                  />
                </div>
              );
            })
          )}

          {typingLabel ? (
            <div className="mt-2.5">
              <TypingIndicator label={typingLabel} />
            </div>
          ) : null}

          <div ref={bottomRef} className="h-px shrink-0" aria-hidden="true" />
        </div>
      </div>

      {showNewPill ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            className="pointer-events-auto inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-md transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />
            New messages
          </button>
        </div>
      ) : null}
    </div>
  );
}
