'use client';

import { useState } from 'react';
import {
  Bell,
  ChevronRight,
  CloudUpload,
  Database,
  Image as ImageIcon,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MessageSquare,
  Palette,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { useAuth } from '@/stores/auth';
import { useNavStore } from '@/stores/nav';
import { APP_THEME_OPTIONS, usePreferencesStore } from '@/stores/preferences';
import { ChatAvatar } from '../chat/ChatAvatar';
import { NearbyDropDialog } from '../nearby/NearbyDropDialog';
import { ChatLockSettingsDialog } from './ChatLockSettingsDialog';
import { ThemePickerDialog } from './ThemePickerDialog';
import { WallpaperPickerDialog } from './WallpaperPickerDialog';

export function SettingsPanel({
  onOpenProfileDialog,
  onOpenBackupDialog,
  onSignOut,
}: {
  onOpenProfileDialog: () => void;
  onOpenBackupDialog: () => void;
  onSignOut: () => void;
}) {
  const user = useAuth((s) => s.user);
  const setActiveSection = useNavStore((s) => s.setActiveSection);
  const { resolvedTheme } = useTheme();
  const appTheme = usePreferencesStore((s) => s.appTheme);
  const hasExplicitTheme = usePreferencesStore((s) => s.hasExplicitTheme);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [chatLockOpen, setChatLockOpen] = useState(false);
  const [nearbyOpen, setNearbyOpen] = useState(false);

  if (!user) return null;

  const activeThemeId = hasExplicitTheme
    ? appTheme
    : resolvedTheme === 'dark'
      ? 'executive-dark'
      : 'executive-charcoal';
  const activeTheme =
    APP_THEME_OPTIONS.find((t) => t.id === activeThemeId) ?? APP_THEME_OPTIONS[0]!;

  const handleQrClick = () => {
    setNearbyOpen(true);
  };

  const rows = [
    {
      icon: KeyRound,
      title: 'Account',
      subtitle: 'Security, phone number, E2EE keys',
      onClick: onOpenProfileDialog,
    },
    {
      icon: Lock,
      title: 'Privacy',
      subtitle: 'Last seen, read receipts, blocked users',
      onClick: onOpenProfileDialog,
    },
    {
      icon: ShieldCheck,
      title: 'Chat Lock',
      subtitle: 'PIN & Fingerprint / Face unlock',
      onClick: () => setChatLockOpen(true),
    },
    {
      icon: ImageIcon,
      title: 'Wallpaper',
      subtitle: 'Offline chat background themes',
      onClick: () => setWallpaperOpen(true),
    },
    {
      icon: Palette,
      title: 'Appearance & Themes',
      subtitle: `${activeTheme.label} (${activeTheme.mode === 'dark' ? 'Dark' : 'Light'})`,
      onClick: () => setThemePickerOpen(true),
      trailing: (
        <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
          <span
            className="size-3.5 rounded-full border border-black/15"
            style={{ backgroundColor: activeTheme.swatches[1] }}
          />
          <span
            className="size-3.5 rounded-full border border-black/15"
            style={{ backgroundColor: activeTheme.swatches[2] }}
          />
        </span>
      ),
    },
    {
      icon: MessageSquare,
      title: 'Chat Preferences',
      subtitle: 'Fonts, bubble colors & language',
      onClick: onOpenProfileDialog,
    },
    {
      icon: Bell,
      title: 'Notifications',
      subtitle: 'Messages, calls, web push alerts',
      onClick: onOpenProfileDialog,
    },
    {
      icon: CloudUpload,
      title: 'Chat Backup',
      subtitle: 'Cloud backup, export & restore',
      onClick: onOpenBackupDialog,
    },
    {
      icon: Database,
      title: 'Storage & Data',
      subtitle: 'Offline cache & media sync',
      onClick: () => toast.info('Offline drafts and queued messages sync automatically via IndexedDB.'),
    },
    {
      icon: Laptop,
      title: 'Devices',
      subtitle: 'Linked devices & active sessions',
      onClick: onOpenProfileDialog,
    },
  ];

  return (
    <div className="flex flex-col gap-3 px-3 py-3">
      {/* User header card */}
      <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3">
        <button
          type="button"
          onClick={() => setActiveSection('profile')}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-foreground">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user.username ? `@${user.username}` : user.phone || user.email}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={handleQrClick}
          aria-label="Copy contact handle"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-primary hover:bg-accent"
        >
          <QrCode className="size-5" aria-hidden="true" />
        </button>
      </div>

      <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/70 bg-card">
        {rows.map(({ icon: Icon, title, subtitle, onClick, trailing }) => (
          <li key={title}>
            <button
              type="button"
              onClick={onClick}
              className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-accent/55"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{title}</p>
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              </div>
              {trailing ?? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={onSignOut}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-danger-border bg-danger-bg px-4 py-2.5 text-sm font-semibold text-danger transition-opacity hover:opacity-90"
      >
        <LogOut className="size-4" aria-hidden="true" />
        Sign out
      </button>

      <WallpaperPickerDialog open={wallpaperOpen} onOpenChange={setWallpaperOpen} />
      <ThemePickerDialog open={themePickerOpen} onOpenChange={setThemePickerOpen} />
      <ChatLockSettingsDialog
        open={chatLockOpen}
        onOpenChange={setChatLockOpen}
        userId={user.id}
        userName={user.name}
      />
      <NearbyDropDialog open={nearbyOpen} onOpenChange={setNearbyOpen} />
    </div>
  );
}
