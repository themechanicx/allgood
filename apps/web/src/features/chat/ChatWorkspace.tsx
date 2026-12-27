'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/stores/auth';
import { ChatHeader } from './ChatHeader';
import { Composer } from './Composer';
import { formatTypingText } from './format';
import { GroupInfoSheet } from './GroupInfoSheet';
import { MessageList } from './MessageList';
import { compareObjectIds } from './ticks';
import { useConversations } from './useConversations';
import { useMessages } from './useMessages';
import { selectTypingUsers, useTypingStore } from './useTypingStore';

const DELIVERED_BATCH_SIZE = 100;

interface ChatWorkspaceProps {
  conversationId: string;
}

export function ChatWorkspace({ conversationId }: ChatWorkspaceProps) {
  const meId = useAuth((s) => s.user?.id ?? '');
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);

  const {
    data: conversations,
    isLoading: isLoadingConversations,
  } = useConversations();

  const conversation = conversations?.find((conv) => conv.id === conversationId) ?? null;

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
    retryMessage,
  } = useMessages(conversationId);

  const typingUserIds = useTypingStore(selectTypingUsers(conversationId));
  const typingLabel = conversation ? formatTypingText(typingUserIds, conversation, meId) : null;

  // Reset Group Info drawer when switching conversations.
  useEffect(() => {
    setGroupInfoOpen(false);
  }, [conversationId]);

  // Acknowledge delivery for incoming messages loaded via HTTP history.
  useEffect(() => {
    if (!meId || messages.length === 0) return;
    const socket = getSocket();
    if (!socket.connected) return;

    const undelivered = messages
      .filter(
        (msg) =>
          !msg.pending &&
          !msg.failed &&
          msg.type === 'text' &&
          msg.senderId !== null &&
          msg.senderId !== meId &&
          !msg.deliveredTo.includes(meId),
      )
      .map((msg) => msg.id);

    for (let i = 0; i < undelivered.length; i += DELIVERED_BATCH_SIZE) {
      const batch = undelivered.slice(i, i + DELIVERED_BATCH_SIZE);
      if (batch.length > 0) {
        socket.emit('message:delivered', { conversationId, messageIds: batch });
      }
    }
  }, [conversationId, meId, messages]);

  // Emit message:read when viewing this conversation with a focused visible window.
  useEffect(() => {
    if (!meId || !conversation || !latestConfirmedId) return;
    if (typeof document === 'undefined') return;
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;

    const meMember = conversation.members.find((m) => m.user.id === meId);
    const shouldRead =
      !meMember ||
      meMember.lastReadMessageId === null ||
      compareObjectIds(meMember.lastReadMessageId, latestConfirmedId) < 0 ||
      conversation.unreadCount > 0;

    if (!shouldRead) return;
    const socket = getSocket();
    if (!socket.connected) return;
    socket.emit('message:read', { conversationId, messageId: latestConfirmedId });
  }, [conversation, conversationId, latestConfirmedId, meId]);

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

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <ChatHeader
        conversation={conversation}
        meId={meId}
        typingLabel={typingLabel}
        onOpenGroupInfo={() => setGroupInfoOpen(true)}
      />

      <MessageList
        conversation={conversation}
        messages={messages}
        meId={meId}
        hasMore={hasMore}
        isLoading={isLoadingMessages}
        isError={isMessagesError}
        isFetchingOlder={isFetchingOlder}
        typingLabel={typingLabel}
        onRetryLoad={() => void refetch()}
        onLoadOlder={loadOlder}
        onRetryMessage={retryMessage}
      />

      <Composer conversationId={conversationId} onSend={sendMessage} />

      {conversation.type === 'group' ? (
        <GroupInfoSheet
          open={groupInfoOpen}
          onOpenChange={setGroupInfoOpen}
          conversation={conversation}
          meId={meId}
        />
      ) : null}
    </div>
  );
}
