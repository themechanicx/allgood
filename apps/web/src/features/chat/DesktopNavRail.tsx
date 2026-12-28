'use client';

import Link from 'next/link';
import {
  Bookmark,
  LayoutGrid,
  MessageCircle,
  Phone,
  Radio,
  Settings,
  Users,
} from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useNavStore, type NavSection } from '@/stores/nav';
import { ChatAvatar } from './ChatAvatar';
import { useConversations } from './useConversations';

const PRIMARY_ITEMS: ReadonlyArray<{
  id: NavSection;
  label: string;
  icon: typeof MessageCircle;
}> = [
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'calls', label: 'Calls', icon: Phone },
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
  const { data: conversations = [] } = useConversations();

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  return (
    <div
      aria-label="Primary navigation"
      className="hidden h-full w-[212px] shrink-0 flex-col justify-between border-r border-border bg-card px-3 py-3 lg:flex"
    >
      <div className="flex flex-col gap-1">
        <Link
          href="/chat"
          onClick={() => setActiveSection('chats')}
          className="mb-3 inline-flex items-center rounded-xl px-2 py-1 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <BrandMark size="sm" />
        </Link>

        <nav className="flex flex-col gap-1" aria-label="Workspace sections">
          {PRIMARY_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id || (id === 'channels' && activeSection === 'updates');
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveSection(id)}
                className={cn(
                  'flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  active
                    ? 'bg-accent text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-accent/55 hover:text-foreground',
                )}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </span>
                {id === 'chats' && totalUnread > 0 ? (
                  <span
                    aria-label={`${totalUnread} unread`}
                    className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#25D366] px-1.5 text-[11px] font-bold text-[#05362e] tabular-nums"
                  >
                    {totalUnread > 99 ? '99+' : totalUnread}
                  </span>
                ) : null}
              </button>
            );
          })}

          <div className="my-2 border-t border-border/70" />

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
                    ? 'bg-accent text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-accent/55 hover:text-foreground',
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
            'flex items-center gap-2.5 rounded-xl border-t border-border/60 px-2 pt-3 pb-1 text-left transition-colors hover:bg-accent/55 focus-visible:outline-2 focus-visible:outline-ring',
            activeSection === 'profile' && 'bg-accent',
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
            <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user.username ? `@${user.username}` : user.phone || user.email || 'Relay Member'}
            </p>
          </div>
        </button>
      ) : null}
    </div>
  );
}
