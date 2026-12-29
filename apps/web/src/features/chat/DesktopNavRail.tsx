'use client';

import Link from 'next/link';
import {
  Bookmark,
  ChevronRight,
  CircleDashed,
  LayoutGrid,
  MessageCircle,
  Phone,
  Radio,
  Settings,
  Users,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { BrandMark } from '@/components/BrandMark';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useNavStore, type NavSection } from '@/stores/nav';
import { APP_THEME_OPTIONS, usePreferencesStore } from '@/stores/preferences';
import { ChatAvatar } from './ChatAvatar';
import { useConversations } from './useConversations';

const PRIMARY_ITEMS: ReadonlyArray<{
  id: NavSection;
  label: string;
  icon: typeof MessageCircle;
}> = [
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'calls', label: 'Calls', icon: Phone },
  { id: 'updates', label: 'Status', icon: CircleDashed },
  { id: 'communities', label: 'Communities', icon: Users },
  { id: 'channels', label: 'Channels', icon: Radio },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
];

const SECONDARY_ITEMS: ReadonlyArray<{
  id: NavSection;
  label: string;
  icon: typeof Bookmark;
}> = [
  { id: 'saved', label: 'Saved', icon: Bookmark },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function DesktopNavRail() {
  const user = useAuth((s) => s.user);
  const activeSection = useNavStore((s) => s.activeSection);
  const setActiveSection = useNavStore((s) => s.setActiveSection);
  const appTheme = usePreferencesStore((s) => s.appTheme);
  const hasExplicitTheme = usePreferencesStore((s) => s.hasExplicitTheme);
  const { resolvedTheme } = useTheme();
  const { data: conversations = [] } = useConversations();

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  const effectiveThemeId = hasExplicitTheme
    ? appTheme
    : resolvedTheme === 'dark'
      ? 'executive-dark'
      : 'executive-charcoal';
  const themeMeta = APP_THEME_OPTIONS.find((t) => t.id === effectiveThemeId);
  const isDarkRail = Boolean(themeMeta?.darkRail || themeMeta?.mode === 'dark');

  return (
    <div
      aria-label="Primary navigation"
      className="hidden h-full w-[216px] shrink-0 flex-col justify-between border-r border-[var(--rail-border)] bg-[var(--rail-bg)] px-3 py-3 text-[var(--rail-fg)] lg:flex"
    >
      <div className="flex flex-col gap-1">
        <Link
          href="/chat"
          onClick={() => setActiveSection('chats')}
          className="mb-3 inline-flex items-center rounded-xl px-2 py-1 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <BrandMark size="sm" variant={isDarkRail ? 'inverted' : 'default'} />
        </Link>

        <nav className="flex flex-col gap-1" aria-label="Workspace sections">
          {PRIMARY_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveSection(id)}
                className={cn(
                  'flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  active
                    ? 'bg-[var(--rail-active-bg)] font-semibold text-[var(--rail-active-fg)] shadow-xs'
                    : 'text-[var(--rail-muted)] hover:bg-[var(--rail-active-bg)]/10 hover:text-[var(--rail-fg)]',
                )}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </span>
                {id === 'chats' && totalUnread > 0 ? (
                  <span
                    aria-label={`${totalUnread} unread`}
                    className={cn(
                      'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums',
                      active
                        ? 'bg-[var(--rail-badge-bg)] text-[var(--rail-badge-fg)]'
                        : 'bg-[var(--badge-bg)] text-[var(--badge-fg)]',
                    )}
                  >
                    {totalUnread > 99 ? '99+' : totalUnread}
                  </span>
                ) : null}
              </button>
            );
          })}

          <div className="my-2 border-t border-[var(--rail-border)]" />

          {SECONDARY_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveSection(id)}
                className={cn(
                  'flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  active
                    ? 'bg-[var(--rail-active-bg)] font-semibold text-[var(--rail-active-fg)] shadow-xs'
                    : 'text-[var(--rail-muted)] hover:bg-[var(--rail-active-bg)]/10 hover:text-[var(--rail-fg)]',
                )}
              >
                <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {user ? (
        <button
          type="button"
          onClick={() => setActiveSection('profile')}
          className={cn(
            'flex items-center gap-2.5 rounded-xl border-t border-[var(--rail-border)] px-2 pt-3 pb-1.5 text-left transition-colors hover:bg-[var(--rail-active-bg)]/10 focus-visible:outline-2 focus-visible:outline-ring',
            activeSection === 'profile' && 'bg-[var(--rail-active-bg)]/15',
          )}
        >
          <ChatAvatar
            name={user.name}
            seed={user.id}
            avatarUrl={user.avatarUrl}
            online
            size="sm"
          />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold text-[var(--rail-fg)]">{user.name}</p>
            <p className="truncate text-xs text-[var(--rail-muted)]">
              {user.email || user.phone || (user.username ? `@${user.username}` : 'Online')}
            </p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-[var(--rail-muted)]" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
