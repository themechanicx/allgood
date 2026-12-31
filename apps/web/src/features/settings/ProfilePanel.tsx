'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import type { PublicUser } from '@chat/shared';
import {
  Camera,
  Link2,
  Loader2,
  Pencil,
  Phone,
  QrCode,
  Share2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from '../chat/ChatAvatar';
import { uploadFile } from '../chat/upload';

export function ProfilePanel({ onEditProfile }: { onEditProfile: () => void }) {
  const user = useAuth((s) => s.user);
  const accessToken = useAuth((s) => s.accessToken);
  const tabScopedDemo = useAuth((s) => s.tabScopedDemo);
  const setSession = useAuth((s) => s.setSession);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  if (!user) return null;

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !accessToken) return;
    setUploading(true);
    try {
      const uploaded = await uploadFile(file, 'avatar');
      const updated = await apiFetch<PublicUser>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarKey: uploaded.key }),
      });
      setSession({ user: updated, accessToken, tabScopedDemo });
      toast.success('Profile photo updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not upload avatar');
    } finally {
      setUploading(false);
    }
  };

  const handleCopy = (label: string, val: string) => {
    void navigator.clipboard
      ?.writeText(val)
      .then(() => toast.success(`${label} copied`))
      .catch(() => toast.info(val));
  };

  const handleShare = () => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}/signup?ref=${user.id}` : '';
    if (typeof navigator !== 'undefined' && navigator.share) {
      void navigator
        .share({ title: `Connect with ${user.name} on allgood?`, url })
        .catch(() => undefined);
    } else {
      handleCopy('Invite link', url);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 px-4 py-6">
      {/* Large centered avatar with circular green camera button */}
      <div className="relative">
        <ChatAvatar name={user.name} seed={user.id} avatarUrl={user.avatarUrl} size="xl" />
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => void handleAvatarChange(e)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
          aria-label="Change profile photo"
          className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full bg-[#25D366] text-white shadow-md ring-2 ring-card hover:bg-[#1ebc5a]"
        >
          {uploading ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
        </button>
      </div>

      <div className="text-center">
        <h2 className="text-lg font-bold text-foreground">{user.name}</h2>
        <p className="text-xs text-muted-foreground">
          {user.username ? `@${user.username}` : user.phone || user.email}
        </p>
        {user.bio ? <p className="mt-1 max-w-xs text-xs text-foreground/80">{user.bio}</p> : null}
      </div>

      {/* 3 Quick Action Pills matching the allgood? Profile mockup */}
      <div className="grid w-full grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onEditProfile}
          className="flex flex-col items-center gap-1 rounded-2xl border border-border/70 bg-card py-2.5 text-[11px] font-medium text-foreground hover:bg-accent/60"
        >
          <Pencil className="size-4 text-primary" aria-hidden="true" />
          Edit Profile
        </button>
        <button
          type="button"
          onClick={() =>
            handleCopy(
              'Handle',
              user.phone || (user.username ? `@${user.username}` : user.email || user.id),
            )
          }
          className="flex flex-col items-center gap-1 rounded-2xl border border-border/70 bg-card py-2.5 text-[11px] font-medium text-foreground hover:bg-accent/60"
        >
          <QrCode className="size-4 text-primary" aria-hidden="true" />
          QR Code
        </button>
        <button
          type="button"
          onClick={handleShare}
          className="flex flex-col items-center gap-1 rounded-2xl border border-border/70 bg-card py-2.5 text-[11px] font-medium text-foreground hover:bg-accent/60"
        >
          <Share2 className="size-4 text-primary" aria-hidden="true" />
          Share
        </button>
      </div>

      {/* About, Phone & Links Cards */}
      <div className="w-full space-y-2.5">
        <div className="flex items-start justify-between gap-2 rounded-2xl border border-border/70 bg-card p-3.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground">About</p>
            <p className="mt-0.5 text-sm text-foreground">
              {user.bio || 'Building ideas into real systems.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onEditProfile}
            aria-label="Edit about"
            className="rounded-lg p-1.5 text-primary hover:bg-accent"
          >
            <Pencil className="size-3.5" />
          </button>
        </div>

        {user.phone ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card p-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Phone className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-muted-foreground">Phone</p>
                <p className="truncate text-sm text-foreground tabular-nums">{user.phone}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onEditProfile}
              aria-label="Edit phone"
              className="rounded-lg p-1.5 text-primary hover:bg-accent"
            >
              <Pencil className="size-3.5" />
            </button>
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-2 rounded-2xl border border-border/70 bg-card p-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <Link2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-muted-foreground">Links</p>
              {user.websiteLink && /^https?:\/\//i.test(user.websiteLink) ? (
                <a
                  href={user.websiteLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 block truncate text-sm text-primary hover:underline"
                >
                  {user.websiteLink}
                </a>
              ) : (
                <p className="mt-0.5 text-xs text-muted-foreground">Add your website link</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onEditProfile}
            aria-label="Edit links"
            className="rounded-lg p-1.5 text-primary hover:bg-accent"
          >
            <Pencil className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
