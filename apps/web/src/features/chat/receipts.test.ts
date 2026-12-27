import type { ConversationDTO } from '@chat/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  createReceiptTracker,
  flushDeliveredReceipts,
  shouldEmitReadReceipt,
} from './receipts';
import type { LocalMessage } from './ticks';

const ME = '676000000000000000000001';
const PEER = '676000000000000000000002';
const CONV = '676000000000000000000900';

const MSG_1 = '676000000000000000000101';
const MSG_2 = '676000000000000000000102';
const MSG_3 = '676000000000000000000103';

function makeMsg(overrides: Partial<LocalMessage> = {}): LocalMessage {
  return {
    id: MSG_1,
    conversationId: CONV,
    senderId: PEER,
    type: 'text',
    text: 'Hi',
    clientId: '11111111-1111-4111-8111-111111111111',
    createdAt: '2026-12-27T07:00:00.000Z',
    deliveredTo: [],
    ...overrides,
  };
}

describe('receipts tracker & flush helpers', () => {
  it('emits only confirmed un-emitted incoming text messages and deduplicates repeats', () => {
    const tracker = createReceiptTracker();
    const emit = vi.fn();
    const socket = { connected: true, emit };

    const messages: LocalMessage[] = [
      makeMsg({ id: MSG_1, senderId: PEER, deliveredTo: [] }),
      makeMsg({ id: MSG_2, senderId: ME, deliveredTo: [] }),
      makeMsg({ id: MSG_3, senderId: null, type: 'system', deliveredTo: [] }),
      makeMsg({ id: 'pending-uuid', senderId: PEER, pending: true, deliveredTo: [] }),
      makeMsg({ id: '676000000000000000000104', senderId: PEER, deliveredTo: [ME] }),
    ];

    const first = flushDeliveredReceipts(socket, CONV, messages, ME, tracker);
    expect(first).toEqual([MSG_1]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('message:delivered', {
      conversationId: CONV,
      messageIds: [MSG_1],
    });

    // Re-running with the same messages emits nothing.
    const second = flushDeliveredReceipts(socket, CONV, messages, ME, tracker);
    expect(second).toEqual([]);
    expect(emit).toHaveBeenCalledTimes(1);

    // Clearing (on disconnect) allows re-sync on reconnect.
    tracker.clear();
    const third = flushDeliveredReceipts(socket, CONV, messages, ME, tracker);
    expect(third).toEqual([MSG_1]);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('does not mark messages emitted while socket is disconnected', () => {
    const tracker = createReceiptTracker();
    const emit = vi.fn();
    const disconnectedSocket = { connected: false, emit };
    const connectedSocket = { connected: true, emit };

    const messages = [makeMsg({ id: MSG_1 })];
    expect(flushDeliveredReceipts(disconnectedSocket, CONV, messages, ME, tracker)).toEqual([]);
    expect(tracker.hasEmitted(CONV, MSG_1)).toBe(false);
    expect(emit).not.toHaveBeenCalled();

    expect(flushDeliveredReceipts(connectedSocket, CONV, messages, ME, tracker)).toEqual([MSG_1]);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('evaluates shouldEmitReadReceipt monotonically', () => {
    const conv: ConversationDTO = {
      id: CONV,
      type: 'direct',
      name: null,
      avatarUrl: null,
      members: [
        {
          user: {
            id: ME,
            name: 'Me',
            email: 'me@example.com',
            avatarUrl: null,
            lastSeen: null,
            isDemo: false,
          },
          role: 'member',
          lastReadMessageId: MSG_2,
          joinedAt: '2026-12-27T00:00:00.000Z',
        },
      ],
      lastMessage: null,
      updatedAt: '2026-12-27T00:00:00.000Z',
      unreadCount: 0,
    };

    expect(shouldEmitReadReceipt(conv, ME, MSG_1)).toBe(false);
    expect(shouldEmitReadReceipt(conv, ME, MSG_2)).toBe(false);
    expect(shouldEmitReadReceipt(conv, ME, MSG_3)).toBe(true);
    expect(shouldEmitReadReceipt({ ...conv, unreadCount: 2 }, ME, MSG_2)).toBe(true);
    expect(shouldEmitReadReceipt(conv, ME, null)).toBe(false);
  });
});
