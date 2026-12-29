'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { AuditLogDTO, DeviceSessionDTO, MergeAccountResultDTO, PublicUser } from '@chat/shared';
import { Bell, BellOff, Camera, ChevronDown, KeyRound, Laptop, Loader2, LogOut, Merge, PhoneCall, ShieldBan, Trash2, Volume2 } from 'lucide-react';
import { GoogleSignInButton } from '@/features/auth/GoogleSignInButton';
import { previewCallRingtone, previewNotificationTone } from '@/features/calls/ringtone';
import { ensureDeviceKeyRegistered, rotateDeviceKey } from '@/features/e2ee/e2eeStore';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import {
  getPushState,
  getServerPushStatus,
  sendTestPush,
  subscribeWebPush,
  syncPushSubscriptionIfGranted,
  unsubscribeWebPush,
  type PushStatus,
} from '@/lib/push';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { uploadFile } from './upload';
import { CONVERSATIONS_QUERY_KEY } from './useConversations';

type SettingsTab = 'profile' | 'privacy' | 'devices' | 'security';

interface ProfileSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: SettingsTab;
}

export function ProfileSettingsDialog({
  open,
  onOpenChange,
  initialTab = 'profile',
}: ProfileSettingsDialogProps) {
  const user = useAuth((s) => s.user);
  const accessToken = useAuth((s) => s.accessToken);
  const setSession = useAuth((s) => s.setSession);
  const tabScopedDemo = useAuth((s) => s.tabScopedDemo);
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<SettingsTab>('profile');
  const [name, setName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [websiteLink, setWebsiteLink] = useState(user?.websiteLink ?? '');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeIdentifier, setMergeIdentifier] = useState('');
  const [mergePassword, setMergePassword] = useState('');
  const [merging, setMerging] = useState(false);
  const [bio, setBio] = useState(user?.bio ?? '');
  const [showLastSeen, setShowLastSeen] = useState<'everyone' | 'contacts' | 'nobody'>(
    user?.privacy?.showLastSeen ?? 'everyone',
  );
  const [sendReadReceipts, setSendReadReceipts] = useState(
    user?.privacy?.sendReadReceipts ?? true,
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatus>('unsupported');
  const [serverSubCount, setServerSubCount] = useState<number | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [blocks, setBlocks] = useState<PublicUser[]>([]);
  const [sessions, setSessions] = useState<DeviceSessionDTO[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDTO[]>([]);
  const [myFingerprint, setMyFingerprint] = useState<string | null>(null);
  const [loadingTab, setLoadingTab] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setName(user?.name ?? '');
    setUsername(user?.username ?? '');
    setEmail(user?.email ?? '');
    setPhone(user?.phone ?? '');
    setWebsiteLink(user?.websiteLink ?? '');
    setMergeOpen(false);
    setMergeIdentifier('');
    setMergePassword('');
    setBio(user?.bio ?? '');
    setShowLastSeen(user?.privacy?.showLastSeen ?? 'everyone');
    setSendReadReceipts(user?.privacy?.sendReadReceipts ?? true);
    void Promise.all([getPushState(), getServerPushStatus()]).then(async ([localState, srv]) => {
      setPushStatus(localState);
      if (srv) {
        setServerSubCount(srv.subscriptionCount);
        if (localState === 'enabled' && srv.subscriptionCount === 0) {
          const synced = await syncPushSubscriptionIfGranted();
          setPushStatus(synced);
          const refreshed = await getServerPushStatus();
          if (refreshed) setServerSubCount(refreshed.subscriptionCount);
        }
      } else {
        setServerSubCount(null);
      }
    });
  }, [open, initialTab, user?.name, user?.username, user?.email, user?.phone, user?.websiteLink, user?.bio, user?.privacy?.showLastSeen, user?.privacy?.sendReadReceipts]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'privacy') {
      setLoadingTab(true);
      apiFetch<PublicUser[]>('/api/users/me/blocks')
        .then(setBlocks)
        .catch(() => setBlocks([]))
        .finally(() => setLoadingTab(false));
    } else if (tab === 'devices') {
      setLoadingTab(true);
      apiFetch<DeviceSessionDTO[]>('/api/auth/sessions')
        .then(setSessions)
        .catch(() => setSessions([]))
        .finally(() => setLoadingTab(false));
    } else if (tab === 'security' && user) {
      setLoadingTab(true);
      Promise.all([
        ensureDeviceKeyRegistered(user.id).catch(() => null),
        apiFetch<AuditLogDTO[]>('/api/users/me/audit-log').catch(() => []),
      ])
        .then(([idInfo, logs]) => {
          setMyFingerprint(idInfo?.fingerprint ?? null);
          setAuditLogs(logs);
        })
        .finally(() => setLoadingTab(false));
    }
  }, [open, tab, user]);

  if (!user) return null;

  const updateUser = (next: PublicUser) => {
    if (accessToken) {
      setSession({ user: next, accessToken, tabScopedDemo });
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      const cleanUsername = username.trim().toLowerCase().replace(/^@/, '');
      const rawLink = websiteLink.trim();
      const normalizedLink =
        rawLink && !/^https?:\/\//i.test(rawLink) ? `https://${rawLink}` : rawLink;
      const cleanEmail = email.trim().toLowerCase();
      const updated = await apiFetch<PublicUser>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: trimmed,
          username: cleanUsername || null,
          ...(cleanEmail && cleanEmail !== (user.email ?? '').toLowerCase() ? { email: cleanEmail } : {}),
          phone: phone.trim() || null,
          websiteLink: normalizedLink || null,
          bio: bio.trim() || null,
        }),
      });
      updateUser(updated);
      toast.success('Profile updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrivacy = async (next: {
    showLastSeen?: 'everyone' | 'contacts' | 'nobody';
    sendReadReceipts?: boolean;
  }) => {
    const prevLast = showLastSeen;
    const prevReceipts = sendReadReceipts;
    if (next.showLastSeen !== undefined) setShowLastSeen(next.showLastSeen);
    if (next.sendReadReceipts !== undefined) setSendReadReceipts(next.sendReadReceipts);
    try {
      const updated = await apiFetch<PublicUser>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          privacy: {
            showLastSeen: next.showLastSeen ?? showLastSeen,
            sendReadReceipts: next.sendReadReceipts ?? sendReadReceipts,
          },
        }),
      });
      updateUser(updated);
      toast.success('Privacy updated');
    } catch {
      setShowLastSeen(prevLast);
      setSendReadReceipts(prevReceipts);
      toast.error('Could not update privacy settings');
    }
  };

  const handleUnblock = async (targetId: string) => {
    try {
      await apiFetch(`/api/users/me/blocks/${encodeURIComponent(targetId)}`, { method: 'DELETE' });
      setBlocks((prev) => prev.filter((b) => b.id !== targetId));
      await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      toast.success('User unblocked');
    } catch {
      toast.error('Could not unblock user');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await apiFetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      toast.success('Device signed out');
    } catch {
      toast.error('Could not revoke session');
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await apiFetch<{ ok: boolean; revokedCount: number }>('/api/auth/sessions', {
        method: 'DELETE',
      });
      setSessions((prev) => prev.filter((s) => s.current));
      toast.success(
        res.revokedCount === 0
          ? 'No other active devices'
          : `Signed out ${res.revokedCount} other ${res.revokedCount === 1 ? 'device' : 'devices'}`,
      );
    } catch {
      toast.error('Could not sign out other devices');
    }
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadFile(file, 'avatar');
      const updated = await apiFetch<PublicUser>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarKey: uploaded.key }),
      });
      updateUser(updated);
      toast.success('Profile photo updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not upload avatar');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setUploading(true);
    try {
      const updated = await apiFetch<PublicUser>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarKey: null }),
      });
      updateUser(updated);
      toast.success('Profile photo removed');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove avatar');
    } finally {
      setUploading(false);
    }
  };

  const handleTogglePush = async () => {
    setPushBusy(true);
    try {
      if (pushStatus === 'enabled') {
        await unsubscribeWebPush();
        setPushStatus('disabled');
        const srv = await getServerPushStatus();
        if (srv) setServerSubCount(srv.subscriptionCount);
        toast.success('Push notifications turned off');
      } else {
        const res = await subscribeWebPush();
        setPushStatus(res);
        const srv = await getServerPushStatus();
        if (srv) setServerSubCount(srv.subscriptionCount);
        if (res === 'enabled') toast.success('Push notifications enabled');
        else if (res === 'denied') toast.error('Notifications blocked in browser settings');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update notification settings');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    try {
      const res = await sendTestPush();
      setServerSubCount(res.subscriptionCount);
      if (!res.enabled) {
        toast.error('Web Push is not configured on the server');
      } else if (res.sent > 0) {
        toast.success(`Test alert sent to ${res.sent} ${res.sent === 1 ? 'device' : 'devices'}`);
      } else if (res.lastError) {
        toast.error(`Push failed: ${res.lastError}`);
      } else {
        toast.error('No registered push devices found — toggle Off then Enable.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send test alert');
    } finally {
      setTestingPush(false);
    }
  };

  const runMerge = async (payload: { identifier?: string; password?: string; googleIdToken?: string }) => {
    const confirmed = window.confirm(
      'Merge that duplicate account into this account? Its chats, messages, contacts, and stories will move here and the duplicate login will be deleted.',
    );
    if (!confirmed) return;
    setMerging(true);
    try {
      const res = await apiFetch<MergeAccountResultDTO>('/api/auth/merge-account', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      updateUser(res.user);
      setMergeOpen(false);
      setMergeIdentifier('');
      setMergePassword('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['stories'] }),
        queryClient.invalidateQueries({ queryKey: ['contacts'] }),
      ]);
      toast.success(
        `Accounts merged (${res.mergedConversations} ${res.mergedConversations === 1 ? 'chat' : 'chats'}, ${res.mergedMessages} messages)`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not merge accounts');
    } finally {
      setMerging(false);
    }
  };

  const dirty =
    name.trim() !== user.name ||
    username.trim().toLowerCase().replace(/^@/, '') !== (user.username ?? '') ||
    email.trim().toLowerCase() !== (user.email ?? '').toLowerCase() ||
    phone.trim() !== (user.phone ?? '') ||
    websiteLink.trim() !== (user.websiteLink ?? '') ||
    (bio.trim() || '') !== (user.bio ?? '');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Profile & settings</DialogTitle>
          <DialogDescription>Manage your profile, privacy, notifications, and devices.</DialogDescription>
        </DialogHeader>

        <div role="tablist" aria-label="Settings sections" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
          {(['profile', 'privacy', 'devices', 'security'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                'rounded-md px-2 py-1.5 text-xs font-medium capitalize transition-colors',
                tab === t ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === 'profile' ? (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="relative">
                <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="lg" />
                {uploading ? (
                  <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  id="profile-avatar-input"
                  name="profileAvatar"
                  aria-label="Upload profile photo"
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => void handleAvatarChange(e)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  <Camera className="size-4" aria-hidden="true" />
                  Change photo
                </Button>
                {user.avatarUrl ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={uploading}
                    onClick={() => void handleRemoveAvatar()}
                    className="text-danger hover:text-danger"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="profile-display-name" className="text-xs font-medium text-muted-foreground">
                  Display name
                </label>
                <Input
                  id="profile-display-name"
                  name="displayName"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={50}
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="profile-username" className="text-xs font-medium text-muted-foreground">
                  Username (@handle)
                </label>
                <Input
                  id="profile-username"
                  name="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  maxLength={24}
                  placeholder="your_handle"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="profile-bio" className="text-xs font-medium text-muted-foreground">
                  Bio / About
                </label>
                <Input
                  id="profile-bio"
                  name="bio"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={160}
                  placeholder="Hey there, I'm on Relay"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="profile-phone" className="text-xs font-medium text-muted-foreground">
                    Phone number
                  </label>
                  <Input
                    id="profile-phone"
                    name="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="profile-link" className="text-xs font-medium text-muted-foreground">
                    Website / Link
                  </label>
                  <Input
                    id="profile-link"
                    name="websiteLink"
                    type="url"
                    value={websiteLink}
                    onChange={(e) => setWebsiteLink(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
              </div>
              {!user.isDemo && !user.isGuest ? (
                <div className="space-y-1">
                  <label htmlFor="profile-email" className="text-xs font-medium text-muted-foreground">
                    Email address
                  </label>
                  <Input
                    id="profile-email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                {!user.isDemo && !user.isGuest ? (
                  <p className="truncate text-[11px] text-muted-foreground">
                    Link both phone and email here so contacts see one chat.
                  </p>
                ) : (
                  <span />
                )}
                <Button type="submit" size="sm" disabled={saving || !name.trim() || !dirty}>
                  {saving ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </form>

            {!user.isDemo && !user.isGuest ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <button
                  type="button"
                  onClick={() => setMergeOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-sm font-medium text-foreground"
                >
                  <span className="flex items-center gap-2">
                    <Merge className="size-4 text-primary" aria-hidden="true" />
                    Merge duplicate account
                  </span>
                  <ChevronDown
                    className={cn('size-4 text-muted-foreground transition-transform', mergeOpen && 'rotate-180')}
                    aria-hidden="true"
                  />
                </button>
                {mergeOpen ? (
                  <div className="mt-3 space-y-2.5 border-t border-border/60 pt-2.5">
                    <p className="text-xs text-muted-foreground">
                      Already signed up separately with Email/Google and a phone number? Merge the other account into this one so chats, messages, and contacts combine under one person.
                    </p>
                    <Input
                      aria-label="Other account email or phone"
                      placeholder="Other account email or phone (+91…)"
                      value={mergeIdentifier}
                      onChange={(e) => setMergeIdentifier(e.target.value)}
                      disabled={merging}
                    />
                    <Input
                      aria-label="Other account password"
                      type="password"
                      placeholder="Other account password"
                      value={mergePassword}
                      onChange={(e) => setMergePassword(e.target.value)}
                      disabled={merging}
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={merging || !mergeIdentifier.trim() || !mergePassword}
                      onClick={() =>
                        void runMerge({
                          identifier: mergeIdentifier.trim(),
                          password: mergePassword,
                        })
                      }
                    >
                      {merging ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                      {merging ? 'Merging…' : 'Merge into this account'}
                    </Button>
                    <div className="pt-1">
                      <GoogleSignInButton
                        buttonLabel="Merge with Google account"
                        onCredential={(idToken) => runMerge({ googleIdToken: idToken })}
                        onError={(msg) => toast.error(msg)}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">Push notifications</p>
                  <p className="text-xs text-muted-foreground">
                    {pushStatus === 'enabled'
                      ? `Alerts enabled${serverSubCount !== null ? ` · ${serverSubCount} synced ${serverSubCount === 1 ? 'device' : 'devices'}` : ''}.`
                      : pushStatus === 'unconfigured'
                        ? 'Add VAPID keys on the server to activate push.'
                        : pushStatus === 'denied'
                          ? 'Blocked in browser — tap the lock icon in your address bar → Permissions → Allow Notifications, then reload.'
                          : pushStatus === 'unsupported'
                            ? 'Not supported in this browser.'
                            : 'Get notified when Relay is closed or in the background.'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant={pushStatus === 'enabled' ? 'secondary' : 'outline'}
                  size="sm"
                  disabled={
                    pushBusy ||
                    pushStatus === 'unconfigured' ||
                    pushStatus === 'unsupported' ||
                    pushStatus === 'denied'
                  }
                  onClick={() => void handleTogglePush()}
                >
                  {pushStatus === 'enabled' ? (
                    <>
                      <BellOff className="size-4" aria-hidden="true" />
                      Off
                    </>
                  ) : (
                    <>
                      <Bell className="size-4" aria-hidden="true" />
                      Enable
                    </>
                  )}
                </Button>
              </div>
              {pushStatus === 'enabled' ? (
                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                  <p className="text-[11px] text-muted-foreground">
                    On Android, set Relay/Chrome battery to &quot;Unrestricted&quot; for reliable closed-app rings.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testingPush}
                    onClick={() => void handleTestPush()}
                    className="h-7 shrink-0 text-xs"
                  >
                    {testingPush ? 'Sending…' : 'Test alert'}
                  </Button>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => previewCallRingtone()}
                  className="h-7 gap-1.5 text-xs"
                >
                  <PhoneCall className="size-3.5 text-primary" aria-hidden="true" />
                  Call ringtone
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => previewNotificationTone()}
                  className="h-7 gap-1.5 text-xs"
                >
                  <Volume2 className="size-3.5 text-primary" aria-hidden="true" />
                  Message sound
                </Button>
                {typeof window !== 'undefined' && window.RelayNative?.triggerTestIncomingCall ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => window.RelayNative?.triggerTestIncomingCall?.()}
                    className="h-7 gap-1.5 text-xs"
                  >
                    Test native ring
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'privacy' ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="privacy-last-seen" className="text-xs font-medium text-muted-foreground">
                Last seen & online status
              </label>
              <select
                id="privacy-last-seen"
                value={showLastSeen}
                onChange={(e) =>
                  void handleSavePrivacy({
                    showLastSeen: e.target.value as 'everyone' | 'contacts' | 'nobody',
                  })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <option value="everyone">Everyone</option>
                <option value="contacts">Contacts</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3">
              <div>
                <p className="text-sm font-medium text-foreground">Read receipts</p>
                <p className="text-xs text-muted-foreground">
                  Show blue ticks when you read messages.
                </p>
              </div>
              <input
                type="checkbox"
                aria-label="Send read receipts"
                checked={sendReadReceipts}
                onChange={(e) => void handleSavePrivacy({ sendReadReceipts: e.target.checked })}
                className="size-4 accent-primary"
              />
            </div>

            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ShieldBan className="size-3.5" aria-hidden="true" />
                Blocked users
              </p>
              {loadingTab ? (
                <p className="text-xs text-muted-foreground">Loading…</p>
              ) : blocks.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  No blocked users.
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {blocks.map((b) => (
                    <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="truncate text-sm text-foreground">{b.name}</span>
                      <Button variant="outline" size="sm" onClick={() => void handleUnblock(b.id)}>
                        Unblock
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {tab === 'devices' ? (
          <div className="space-y-3">
            {loadingTab ? (
              <p className="text-xs text-muted-foreground">Loading active sessions…</p>
            ) : sessions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                No active device sessions found.
              </p>
            ) : (
              <ul className="relay-scroll max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Laptop className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {s.deviceLabel}
                          {s.current ? (
                            <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                              This device
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          Active {new Date(s.lastUsedAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    {!s.current ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-danger hover:text-danger"
                        onClick={() => void handleRevokeSession(s.id)}
                      >
                        Revoke
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {sessions.some((s) => !s.current) ? (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => void handleRevokeOthers()}
              >
                <LogOut className="size-4" aria-hidden="true" />
                Sign out other devices
              </Button>
            ) : null}
          </div>
        ) : null}
        {tab === 'security' ? (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <KeyRound className="size-4 text-emerald-500" aria-hidden="true" />
                  Device E2EE key
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void rotateDeviceKey(user.id)
                      .then((fresh) => {
                        setMyFingerprint(fresh.fingerprint);
                        toast.success('Encryption key rotated');
                        return apiFetch<AuditLogDTO[]>('/api/users/me/audit-log');
                      })
                      .then(setAuditLogs)
                      .catch(() => toast.error('Could not rotate key'));
                  }}
                >
                  Rotate key
                </Button>
              </div>
              <p className="truncate font-mono text-[11px] text-muted-foreground">
                {myFingerprint ? `${myFingerprint.slice(0, 40)}…` : 'Web Crypto key active on supported browsers'}
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Security audit log</p>
              {loadingTab ? (
                <p className="text-xs text-muted-foreground">Loading…</p>
              ) : auditLogs.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  No security events recorded yet.
                </p>
              ) : (
                <ul className="relay-scroll max-h-44 divide-y divide-border overflow-y-auto rounded-lg border border-border text-xs">
                  {auditLogs.map((log) => (
                    <li key={log.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="font-mono text-foreground">{log.action}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
