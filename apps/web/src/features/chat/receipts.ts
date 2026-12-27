import type { ConversationDTO } from '@chat/shared';
import type { ChatSocket } from '@/lib/socket';
import { compareObjectIds, isObjectId, type LocalMessage } from './ticks';

const DELIVERED_BATCH_SIZE = 100;

export interface ReceiptTracker {
  collectUndelivered: (
    conversationId: string,
    messages: LocalMessage[],
    meId: string,
  ) => string[];
  markEmitted: (conversationId: string, messageIds: string[]) => void;
  hasEmitted: (conversationId: string, messageId: string) => boolean;
  clear: () => void;
}

function makeKey(conversationId: string, messageId: string): string {
  return `${conversationId}:${messageId}`;
}

export function createReceiptTracker(): ReceiptTracker {
  const emitted = new Set<string>();

  return {
    collectUndelivered(conversationId, messages, meId) {
      if (!meId || messages.length === 0) return [];
      const seenInBatch = new Set<string>();
      const ids: string[] = [];

      for (const msg of messages) {
        if (msg.pending || msg.failed || !isObjectId(msg.id)) continue;
        if (msg.type !== 'text' || msg.senderId === null || msg.senderId === meId) continue;
        if (msg.deliveredTo.includes(meId)) continue;
        if (seenInBatch.has(msg.id)) continue;
        if (emitted.has(makeKey(conversationId, msg.id))) continue;
        seenInBatch.add(msg.id);
        ids.push(msg.id);
      }

      return ids;
    },

    markEmitted(conversationId, messageIds) {
      for (const id of messageIds) {
        emitted.add(makeKey(conversationId, id));
      }
    },

    hasEmitted(conversationId, messageId) {
      return emitted.has(makeKey(conversationId, messageId));
    },

    clear() {
      emitted.clear();
    },
  };
}

export const receiptTracker = createReceiptTracker();

export function isDocumentActive(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    document.hasFocus()
  );
}

export function flushDeliveredReceipts(
  socket: Pick<ChatSocket, 'connected' | 'emit'>,
  conversationId: string,
  messages: LocalMessage[],
  meId: string,
  tracker: ReceiptTracker = receiptTracker,
): string[] {
  if (!socket.connected) return [];

  const ids = tracker.collectUndelivered(conversationId, messages, meId);
  if (ids.length === 0) return [];

  tracker.markEmitted(conversationId, ids);
  for (let i = 0; i < ids.length; i += DELIVERED_BATCH_SIZE) {
    const batch = ids.slice(i, i + DELIVERED_BATCH_SIZE);
    if (batch.length > 0) {
      socket.emit('message:delivered', { conversationId, messageIds: batch });
    }
  }
  return ids;
}

export function shouldEmitReadReceipt(
  conversation: ConversationDTO | undefined,
  meId: string,
  latestConfirmedId: string | null,
): boolean {
  if (!meId || !conversation || !latestConfirmedId) return false;
  const meMember = conversation.members.find((m) => m.user.id === meId);
  return (
    !meMember ||
    meMember.lastReadMessageId === null ||
    compareObjectIds(meMember.lastReadMessageId, latestConfirmedId) < 0 ||
    conversation.unreadCount > 0
  );
}
