import type { ConversationDTO, ConversationMemberDTO, MessageDTO, PublicUser } from '@chat/shared';
import { describe, expect, it } from 'vitest';
import { messageStatus, type LocalMessage } from './ticks';

const ME = '676000000000000000000001';
const ALICE = '676000000000000000000002';
const BOB = '676000000000000000000003';

const MSG_1 = '676000000000000000000101';
const MSG_2 = '676000000000000000000102';
const MSG_3 = '676000000000000000000103';

function makeUser(id: string, name: string): PublicUser {
  return {
    id,
    name,
    email: `${name.toLowerCase()}@example.com`,
    avatarUrl: null,
    lastSeen: null,
    isDemo: false,
  };
}

function makeMember(
  id: string,
  name: string,
  lastReadMessageId: string | null = null,
  role: 'admin' | 'member' = 'member',
): ConversationMemberDTO {
  return {
    user: makeUser(id, name),
    role,
    lastReadMessageId,
    joinedAt: '2026-12-27T00:00:00.000Z',
  };
}

function makeConversation(
  members: ConversationMemberDTO[],
  type: 'direct' | 'group' = members.length > 2 ? 'group' : 'direct',
): ConversationDTO {
  return {
    id: '676000000000000000000900',
    type,
    name: type === 'group' ? 'Team' : null,
    avatarUrl: null,
    members,
    lastMessage: null,
    updatedAt: '2026-12-27T00:00:00.000Z',
    unreadCount: 0,
  };
}

function makeMessage(overrides: Partial<LocalMessage> = {}): LocalMessage {
  const base: MessageDTO = {
    id: MSG_2,
    conversationId: '676000000000000000000900',
    senderId: ME,
    type: 'text',
    text: 'Hello',
    clientId: '11111111-1111-4111-8111-111111111111',
    createdAt: '2026-12-27T07:00:00.000Z',
    deliveredTo: [],
  };
  return { ...base, ...overrides };
}

describe('messageStatus', () => {
  it('returns pending for optimistic messages without server ack', () => {
    const conv = makeConversation([makeMember(ME, 'Me'), makeMember(ALICE, 'Alice', MSG_3)]);
    const msg = makeMessage({ pending: true, deliveredTo: [ALICE] });
    expect(messageStatus(msg, conv, ME)).toBe('pending');
  });

  it('returns failed for failed optimistic sends', () => {
    const conv = makeConversation([makeMember(ME, 'Me'), makeMember(ALICE, 'Alice')]);
    const msg = makeMessage({ failed: true });
    expect(messageStatus(msg, conv, ME)).toBe('failed');
  });

  it('returns sent when neither delivered nor read in a direct chat', () => {
    const conv = makeConversation([makeMember(ME, 'Me'), makeMember(ALICE, 'Alice', MSG_1)]);
    const msg = makeMessage({ id: MSG_2, deliveredTo: [] });
    expect(messageStatus(msg, conv, ME)).toBe('sent');
  });

  it('returns delivered when every other member is in deliveredTo', () => {
    const conv = makeConversation([makeMember(ME, 'Me'), makeMember(ALICE, 'Alice', MSG_1)]);
    const msg = makeMessage({ id: MSG_2, deliveredTo: [ALICE] });
    expect(messageStatus(msg, conv, ME)).toBe('delivered');
  });

  it('returns read when every other member has lastReadMessageId >= msg.id', () => {
    const conv = makeConversation([makeMember(ME, 'Me'), makeMember(ALICE, 'Alice', MSG_2)]);
    const msg = makeMessage({ id: MSG_2, deliveredTo: [] });
    expect(messageStatus(msg, conv, ME)).toBe('read');
  });

  it('returns delivered in a 3-member group when only one of two other members has read', () => {
    const conv = makeConversation([
      makeMember(ME, 'Me', MSG_3, 'admin'),
      makeMember(ALICE, 'Alice', MSG_3),
      makeMember(BOB, 'Bob', MSG_1),
    ]);
    const msg = makeMessage({ id: MSG_2, deliveredTo: [ALICE, BOB] });
    expect(messageStatus(msg, conv, ME)).toBe('delivered');
  });

  it('returns read in a 3-member group when both other members have read (exact and newer)', () => {
    const conv = makeConversation([
      makeMember(ME, 'Me', null, 'admin'),
      makeMember(ALICE, 'Alice', MSG_2),
      makeMember(BOB, 'Bob', MSG_3),
    ]);
    const msg = makeMessage({ id: MSG_2, deliveredTo: [ALICE, BOB] });
    expect(messageStatus(msg, conv, ME)).toBe('read');
  });

  it('returns sent in a 3-member group when only one of two other members is in deliveredTo', () => {
    const conv = makeConversation([
      makeMember(ME, 'Me', MSG_3, 'admin'),
      makeMember(ALICE, 'Alice', null),
      makeMember(BOB, 'Bob', null),
    ]);
    const msg = makeMessage({ id: MSG_2, deliveredTo: [ALICE] });
    expect(messageStatus(msg, conv, ME)).toBe('sent');
  });

  it('compares 24-hex ObjectId strings case-insensitively', () => {
    const lowerId = '676000000000000000000abc';
    const upperNewer = '676000000000000000000ABD';
    const conv = makeConversation([makeMember(ME, 'Me'), makeMember(ALICE, 'Alice', upperNewer)]);
    const msg = makeMessage({ id: lowerId, deliveredTo: [] });
    expect(messageStatus(msg, conv, ME)).toBe('read');
  });

  it('returns sent for a solo group with no other members', () => {
    const conv = makeConversation([makeMember(ME, 'Me', MSG_3, 'admin')], 'group');
    const msg = makeMessage({ id: MSG_2, deliveredTo: [] });
    expect(messageStatus(msg, conv, ME)).toBe('sent');
  });
});
