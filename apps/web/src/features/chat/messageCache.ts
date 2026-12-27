import type { ConversationDTO, MessageDTO, PublicUser } from '@chat/shared';
import type { InfiniteData } from '@tanstack/react-query';
import { compareObjectIds, isObjectId, type LocalMessage } from './ticks';

export interface MessagesPage {
  messages: LocalMessage[];
  hasMore: boolean;
}

export type MessagesInfiniteData = InfiniteData<MessagesPage, string | undefined>;

export function isConfirmedMessage(msg: LocalMessage): boolean {
  return !msg.pending && !msg.failed && isObjectId(msg.id);
}

function mergeDelivered(a: string[], b: string[]): string[] {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const merged = new Set<string>(a);
  for (const id of b) {
    merged.add(id);
  }
  return Array.from(merged);
}

function mergeMessages(existing: LocalMessage, incoming: LocalMessage): LocalMessage {
  const existingConfirmed = isConfirmedMessage(existing);
  const incomingConfirmed = isConfirmedMessage(incoming);

  // Never downgrade a confirmed server message to a pending/failed optimistic copy.
  const base = existingConfirmed && !incomingConfirmed ? existing : incoming;
  const deliveredTo = mergeDelivered(existing.deliveredTo, incoming.deliveredTo);

  if (existingConfirmed || incomingConfirmed) {
    const confirmedBase = existingConfirmed ? existing : incoming;
    return {
      ...confirmedBase,
      ...base,
      id: confirmedBase.id,
      deliveredTo,
      starredByMe: base.starredByMe ?? confirmedBase.starredByMe,
      pending: false,
      failed: false,
    };
  }

  return {
    ...existing,
    ...incoming,
    deliveredTo,
  };
}

function compareMessagesChronological(a: LocalMessage, b: LocalMessage): number {
  const aConfirmed = isConfirmedMessage(a);
  const bConfirmed = isConfirmedMessage(b);
  if (aConfirmed && bConfirmed) {
    return compareObjectIds(a.id, b.id);
  }
  if (aConfirmed !== bConfirmed) {
    return aConfirmed ? -1 : 1;
  }
  const timeDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (timeDiff !== 0) return timeDiff;
  return a.clientId.localeCompare(b.clientId);
}

function matchesMessage(existing: LocalMessage, incoming: LocalMessage): boolean {
  if (existing.id === incoming.id) return true;
  if (existing.clientId && incoming.clientId && existing.clientId === incoming.clientId) {
    return true;
  }
  return false;
}

export function upsertMessageInPages(
  data: MessagesInfiniteData | undefined,
  incoming: LocalMessage,
  options: { seedIfMissing?: boolean } = {},
): { inserted: boolean; data: MessagesInfiniteData | undefined } {
  if (!data || data.pages.length === 0) {
    if (!options.seedIfMissing) {
      return { inserted: false, data };
    }
    return {
      inserted: true,
      data: {
        pages: [{ messages: [incoming], hasMore: false }],
        pageParams: [undefined],
      },
    };
  }

  let matched = false;
  let wasConfirmed = false;

  const nextPages = data.pages.map((page) => {
    let changed = false;
    const nextMessages = page.messages.map((msg) => {
      if (!matchesMessage(msg, incoming)) return msg;
      matched = true;
      wasConfirmed = wasConfirmed || isConfirmedMessage(msg);
      changed = true;
      return mergeMessages(msg, incoming);
    });
    return changed ? { ...page, messages: nextMessages } : page;
  });

  if (matched) {
    return {
      inserted: !wasConfirmed && isConfirmedMessage(incoming),
      data: { ...data, pages: nextPages },
    };
  }

  const newestPage = data.pages[0]!;
  const appended = [...newestPage.messages, incoming].sort(compareMessagesChronological);
  const updatedPages = [
    { ...newestPage, messages: appended },
    ...data.pages.slice(1),
  ];

  return {
    inserted: true,
    data: { ...data, pages: updatedPages },
  };
}

export function mergeAfterMessagesInPages(
  data: MessagesInfiniteData | undefined,
  incomingList: MessageDTO[],
): MessagesInfiniteData | undefined {
  if (!data || incomingList.length === 0) return data;
  let current: MessagesInfiniteData | undefined = data;
  for (const msg of incomingList) {
    current = upsertMessageInPages(current, msg).data;
  }
  return current;
}

export function removeMessageFromPages(
  data: MessagesInfiniteData | undefined,
  messageId: string,
): MessagesInfiniteData | undefined {
  if (!data) return data;
  let changed = false;
  const nextPages = data.pages.map((page) => {
    const filtered = page.messages.filter((m) => m.id !== messageId);
    if (filtered.length !== page.messages.length) {
      changed = true;
      return { ...page, messages: filtered };
    }
    return page;
  });
  return changed ? { ...data, pages: nextPages } : data;
}

export function applyUserUpdatedToConversations(
  list: ConversationDTO[] | undefined,
  user: PublicUser,
): ConversationDTO[] | undefined {
  if (!list) return list;
  let changed = false;
  const next = list.map((conv) => {
    let convChanged = false;
    const members = conv.members.map((m) => {
      if (m.user.id !== user.id) return m;
      convChanged = true;
      return {
        ...m,
        user: {
          ...m.user,
          name: user.name,
          avatarUrl: user.avatarUrl,
        },
      };
    });
    if (!convChanged) return conv;
    changed = true;
    return { ...conv, members };
  });
  return changed ? next : list;
}

export function updateLocalMessageFlags(
  data: MessagesInfiniteData | undefined,
  clientId: string,
  flags: { pending?: boolean; failed?: boolean },
): MessagesInfiniteData | undefined {
  if (!data) return data;
  let changed = false;
  const nextPages = data.pages.map((page) => {
    let pageChanged = false;
    const nextMessages = page.messages.map((msg) => {
      if (msg.clientId !== clientId || isConfirmedMessage(msg)) return msg;
      pageChanged = true;
      changed = true;
      return { ...msg, ...flags };
    });
    return pageChanged ? { ...page, messages: nextMessages } : page;
  });
  return changed ? { ...data, pages: nextPages } : data;
}

export function markMessagesDeliveredInPages(
  data: MessagesInfiniteData | undefined,
  messageIds: string[],
  userId: string,
): MessagesInfiniteData | undefined {
  if (!data || messageIds.length === 0) return data;
  const targetSet = new Set(messageIds);
  let changed = false;

  const nextPages = data.pages.map((page) => {
    let pageChanged = false;
    const nextMessages = page.messages.map((msg) => {
      if (!targetSet.has(msg.id) || msg.deliveredTo.includes(userId)) return msg;
      pageChanged = true;
      changed = true;
      return { ...msg, deliveredTo: [...msg.deliveredTo, userId] };
    });
    return pageChanged ? { ...page, messages: nextMessages } : page;
  });

  return changed ? { ...data, pages: nextPages } : data;
}

export function flattenMessages(data: MessagesInfiniteData | undefined): LocalMessage[] {
  if (!data || data.pages.length === 0) return [];
  const byKey = new Map<string, LocalMessage>();

  // pages[0] is newest; pages[n-1] is oldest.
  for (let i = data.pages.length - 1; i >= 0; i -= 1) {
    const page = data.pages[i];
    if (!page) continue;
    for (const msg of page.messages) {
      const key = msg.clientId || msg.id;
      const existing = byKey.get(key);
      if (existing) {
        byKey.set(key, mergeMessages(existing, msg));
      } else {
        byKey.set(key, msg);
      }
    }
  }

  return Array.from(byKey.values()).sort(compareMessagesChronological);
}

export function getLatestConfirmedMessageId(
  data: MessagesInfiniteData | undefined,
): string | null {
  if (!data) return null;
  let latest: string | null = null;
  for (const page of data.pages) {
    for (const msg of page.messages) {
      if (!isConfirmedMessage(msg)) continue;
      if (latest === null || compareObjectIds(msg.id, latest) > 0) {
        latest = msg.id;
      }
    }
  }
  return latest;
}

export function sortConversations(convs: ConversationDTO[]): ConversationDTO[] {
  return [...convs].sort((a, b) => {
    const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (diff !== 0) return diff;
    return compareObjectIds(b.id, a.id);
  });
}

export function upsertConversation(
  list: ConversationDTO[] | undefined,
  conv: ConversationDTO,
): ConversationDTO[] {
  const current = list ?? [];
  const existingIdx = current.findIndex((item) => item.id === conv.id);
  const next =
    existingIdx === -1
      ? [conv, ...current]
      : current.map((item, idx) => (idx === existingIdx ? conv : item));
  return sortConversations(next);
}

export function removeConversationFromList(
  list: ConversationDTO[] | undefined,
  conversationId: string,
): ConversationDTO[] {
  if (!list) return [];
  return list.filter((conv) => conv.id !== conversationId);
}

export function applyNewMessageToConversations(
  list: ConversationDTO[] | undefined,
  msg: MessageDTO,
  options: { incrementUnread: boolean },
): { found: boolean; list: ConversationDTO[] | undefined } {
  if (!list) return { found: false, list };
  const target = list.find((conv) => conv.id === msg.conversationId);
  if (!target) return { found: false, list };

  const updatedList = list.map((conv) => {
    if (conv.id !== msg.conversationId) return conv;

    let nextLastMessage = conv.lastMessage;
    let nextUpdatedAt = conv.updatedAt;

    if (!conv.lastMessage || compareObjectIds(msg.id, conv.lastMessage.id) > 0) {
      nextLastMessage = msg;
      if (Date.parse(msg.createdAt) >= Date.parse(conv.updatedAt)) {
        nextUpdatedAt = msg.createdAt;
      }
    } else if (compareObjectIds(msg.id, conv.lastMessage.id) === 0) {
      nextLastMessage = {
        ...conv.lastMessage,
        deliveredTo: mergeDelivered(conv.lastMessage.deliveredTo, msg.deliveredTo),
      };
    }

    return {
      ...conv,
      lastMessage: nextLastMessage,
      updatedAt: nextUpdatedAt,
      unreadCount: options.incrementUnread ? conv.unreadCount + 1 : conv.unreadCount,
    };
  });

  return { found: true, list: sortConversations(updatedList) };
}

export function applyDeliveredToConversations(
  list: ConversationDTO[] | undefined,
  conversationId: string,
  messageIds: string[],
  userId: string,
): ConversationDTO[] | undefined {
  if (!list || messageIds.length === 0) return list;
  const idSet = new Set(messageIds);
  let changed = false;

  const next = list.map((conv) => {
    if (conv.id !== conversationId || !conv.lastMessage) return conv;
    if (!idSet.has(conv.lastMessage.id)) return conv;
    if (conv.lastMessage.deliveredTo.includes(userId)) return conv;
    changed = true;
    return {
      ...conv,
      lastMessage: {
        ...conv.lastMessage,
        deliveredTo: [...conv.lastMessage.deliveredTo, userId],
      },
    };
  });

  return changed ? next : list;
}

export function applyReadToConversations(
  list: ConversationDTO[] | undefined,
  conversationId: string,
  userId: string,
  messageId: string,
  meId: string,
): ConversationDTO[] | undefined {
  if (!list) return list;
  let changed = false;

  const next = list.map((conv) => {
    if (conv.id !== conversationId) return conv;
    let convChanged = false;

    const members = conv.members.map((member) => {
      if (member.user.id !== userId) return member;
      if (
        member.lastReadMessageId !== null &&
        compareObjectIds(member.lastReadMessageId, messageId) >= 0
      ) {
        return member;
      }
      convChanged = true;
      return { ...member, lastReadMessageId: messageId };
    });

    let unreadCount = conv.unreadCount;
    if (
      userId === meId &&
      unreadCount > 0 &&
      (conv.lastMessage === null || compareObjectIds(messageId, conv.lastMessage.id) >= 0)
    ) {
      unreadCount = 0;
      convChanged = true;
    }

    if (!convChanged) return conv;
    changed = true;
    return { ...conv, members, unreadCount };
  });

  return changed ? next : list;
}

export function applyPresenceToConversations(
  list: ConversationDTO[] | undefined,
  userId: string,
  online: boolean,
  lastSeen: string | null,
): ConversationDTO[] | undefined {
  if (!list) return list;
  let changed = false;

  const next = list.map((conv) => {
    let convChanged = false;
    const members = conv.members.map((member) => {
      if (member.user.id !== userId) return member;
      const nextLastSeen = online ? member.user.lastSeen : (lastSeen ?? member.user.lastSeen);
      if (member.user.online === online && member.user.lastSeen === nextLastSeen) {
        return member;
      }
      convChanged = true;
      return {
        ...member,
        user: {
          ...member.user,
          online,
          lastSeen: nextLastSeen,
        },
      };
    });
    if (!convChanged) return conv;
    changed = true;
    return { ...conv, members };
  });

  return changed ? next : list;
}
