import type { ConversationDTO, ConversationMemberDTO } from '@chat/shared';

const AVATAR_TONES = [
  'bg-teal-100 text-teal-900 dark:bg-teal-950/80 dark:text-teal-200',
  'bg-slate-200 text-slate-900 dark:bg-slate-800 dark:text-slate-100',
  'bg-sky-100 text-sky-900 dark:bg-sky-950/80 dark:text-sky-200',
  'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/80 dark:text-indigo-200',
  'bg-amber-100 text-amber-900 dark:bg-amber-950/75 dark:text-amber-200',
  'bg-rose-100 text-rose-900 dark:bg-rose-950/75 dark:text-rose-200',
  'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/80 dark:text-emerald-200',
] as const;

export function getInitials(name: string): string {
  const cleaned = name.replace(/\([^)]*\)/g, ' ').trim();
  const parts = cleaned
    .split(/\s+/)
    .map((part) => part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return Array.from(parts[0]!)[0]!.toUpperCase();
  return `${Array.from(parts[0]!)[0]!}${Array.from(parts[parts.length - 1]!)[0]!}`.toUpperCase();
}

export function getAvatarToneClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

export function getOtherMember(
  conv: ConversationDTO,
  meId: string,
): ConversationMemberDTO | null {
  return conv.members.find((member) => member.user.id !== meId) ?? null;
}

export function getConversationTitle(conv: ConversationDTO, meId: string): string {
  if (conv.type === 'group') {
    const trimmed = conv.name?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : 'Untitled group';
  }
  if (conv.members.length === 1 && conv.members[0]?.user.id === meId) {
    return 'Message Yourself (You)';
  }
  return getOtherMember(conv, meId)?.user.name ?? 'Conversation';
}

export function isSameLocalDay(aIso: string, bIso: string): boolean {
  const a = new Date(aIso);
  const b = new Date(bIso);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isYesterday(date: Date, now: Date): boolean {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  );
}

function isToday(date: Date, now: Date): boolean {
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
});

const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

const fullDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const numericDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'numeric',
  day: 'numeric',
  year: '2-digit',
});

export function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return timeFormatter.format(date);
}

export function formatListTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (isToday(date, now)) return timeFormatter.format(date);
  if (isYesterday(date, now)) return 'Yesterday';
  if (date.getFullYear() === now.getFullYear()) return shortDateFormatter.format(date);
  return numericDateFormatter.format(date);
}

export function formatDateSeparator(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (isToday(date, now)) return 'Today';
  if (isYesterday(date, now)) return 'Yesterday';
  return fullDateFormatter.format(date);
}

export function formatLastSeen(iso: string | null): string {
  if (!iso) return 'Offline';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Offline';
  const now = new Date();
  if (isToday(date, now)) return `Last seen today at ${timeFormatter.format(date)}`;
  if (isYesterday(date, now)) return `Last seen yesterday at ${timeFormatter.format(date)}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `Last seen ${shortDateFormatter.format(date)}`;
  }
  return `Last seen ${fullDateFormatter.format(date)}`;
}

export function formatTypingText(
  typingUserIds: string[],
  conv: ConversationDTO,
  meId: string,
  modesByKey?: Record<string, 'typing' | 'recording'>,
): string | null {
  const active = typingUserIds.filter((uid) => uid !== meId);
  if (active.length === 0) return null;
  const anyRecording = active.some((uid) => modesByKey?.[`${conv.id}:${uid}`] === 'recording');
  if (conv.type === 'direct') return anyRecording ? 'Recording audio…' : 'Typing…';
  if (active.length === 1) {
    const member = conv.members.find((m) => m.user.id === active[0]);
    const firstName = member?.user.name.trim().split(/\s+/)[0] ?? 'Someone';
    return anyRecording ? `${firstName} is recording audio…` : `${firstName} is typing…`;
  }
  return anyRecording ? `${active.length} recording…` : `${active.length} people typing…`;
}

export function getSenderName(
  senderId: string | null,
  conv: ConversationDTO,
): string {
  if (!senderId) return 'System';
  return conv.members.find((m) => m.user.id === senderId)?.user.name ?? 'Former member';
}
