'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { PublicUser } from '@chat/shared';
import { Bell, BellOff, Camera, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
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
import { getPushState, subscribeWebPush, unsubscribeWebPush, type PushStatus } from '@/lib/push';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { uploadFile } from './upload';

interface ProfileSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProfileSettingsDialog({ open, onOpenChange }: ProfileSettingsDialogProps) {
  const user = useAuth((s) => s.user);
  const accessToken = useAuth((s) => s.accessToken);
  const setSession = useAuth((s) => s.setSession);
  const tabScopedDemo = useAuth((s) => s.tabScopedDemo);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(user?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatus>('unsupported');
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(user?.name ?? '');
      void getPushState().then(setPushStatus);
    }
  }, [open, user?.name]);

  if (!user) return null;

  const updateUser = (next: PublicUser) => {
    if (accessToken) {
      setSession({ user: next, accessToken, tabScopedDemo });
    }
  };

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed === user.name) return;
    setSaving(true);
    try {
      const updated = await apiFetch<PublicUser>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: trimmed }),
      });
      updateUser(updated);
      toast.success('Profile updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update profile');
    } finally {
      setSaving(false);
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
        toast.success('Push notifications turned off');
      } else {
        const res = await subscribeWebPush();
        setPushStatus(res);
        if (res === 'enabled') toast.success('Push notifications enabled');
        else if (res === 'denied') toast.error('Notifications blocked in browser settings');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update notification settings');
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Profile & settings</DialogTitle>
          <DialogDescription>Manage your display name, photo, and notifications.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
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

          <form onSubmit={(e) => void handleSaveName(e)} className="space-y-2">
            <label htmlFor="profile-display-name" className="text-xs font-medium text-muted-foreground">
              Display name
            </label>
            <div className="flex gap-2">
              <Input
                id="profile-display-name"
                name="displayName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={50}
                required
              />
              <Button type="submit" disabled={saving || !name.trim() || name.trim() === user.name}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
            {!user.isDemo && !user.isGuest ? (
              <p className="text-xs text-muted-foreground">{user.email}</p>
            ) : null}
          </form>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Push notifications</p>
              <p className="text-xs text-muted-foreground">
                {pushStatus === 'enabled'
                  ? 'Alerts enabled for new messages and calls.'
                  : pushStatus === 'unconfigured'
                    ? 'Add VAPID keys on the server to activate push.'
                    : pushStatus === 'denied'
                      ? 'Blocked in browser permissions.'
                      : pushStatus === 'unsupported'
                        ? 'Not supported in this browser.'
                        : 'Get notified when Relay is in the background.'}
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
