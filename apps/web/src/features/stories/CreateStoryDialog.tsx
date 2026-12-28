'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { StoryPrivacy } from '@chat/shared';
import { ImagePlus, Loader2 } from 'lucide-react';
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
import { cn } from '@/lib/utils';
import { uploadFile } from '../chat/upload';

const GRADIENTS = [
  'from-emerald-600 to-teal-700',
  'from-sky-600 to-indigo-700',
  'from-violet-600 to-fuchsia-700',
  'from-amber-500 to-rose-600',
  'from-zinc-800 to-neutral-950',
];

const QUICK_STICKERS = ['', '🔥', '✨', '🎉', '❤️', '🚀', '☕', '🎯'];

interface CreateStoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  channelId?: string;
}

export function CreateStoryDialog({
  open,
  onOpenChange,
  onCreated,
  channelId,
}: CreateStoryDialogProps) {
  const [kind, setKind] = useState<'text' | 'image' | 'video'>('text');
  const [text, setText] = useState('');
  const [gradient, setGradient] = useState(GRADIENTS[0]!);
  const [privacy, setPrivacy] = useState<StoryPrivacy>('everyone');
  const [ttlHours, setTtlHours] = useState<6 | 12 | 24 | 48>(24);
  const [stickerOverlay, setStickerOverlay] = useState('');
  const [musicLabel, setMusicLabel] = useState('');
  const [albumName, setAlbumName] = useState('');
  const [publishAt, setPublishAt] = useState('');
  const [mediaKey, setMediaKey] = useState('');
  const [mediaMime, setMediaMime] = useState('');
  const [mediaName, setMediaName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadFile(file, 'attachment');
      setMediaKey(uploaded.key);
      setMediaMime(uploaded.mime);
      setMediaName(uploaded.name);
      setKind(uploaded.mime.startsWith('video/') ? 'video' : 'image');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const reset = () => {
    setKind('text');
    setText('');
    setMediaKey('');
    setMediaMime('');
    setMediaName('');
    setStickerOverlay('');
    setMusicLabel('');
    setAlbumName('');
    setPublishAt('');
    setTtlHours(24);
    setPrivacy('everyone');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (kind === 'text' && !text.trim()) {
      toast.error('Write something for your story');
      return;
    }
    if ((kind === 'image' || kind === 'video') && !mediaKey) {
      toast.error('Upload a photo or video first');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          text: text.trim(),
          backgroundGradient: gradient,
          privacy,
          ttlHours,
          ...(mediaKey ? { mediaKey, mediaMime } : {}),
          ...(stickerOverlay ? { stickerOverlay } : {}),
          ...(musicLabel.trim() ? { musicLabel: musicLabel.trim() } : {}),
          ...(albumName.trim() ? { albumName: albumName.trim() } : {}),
          ...(publishAt ? { publishAt: new Date(publishAt).toISOString() } : {}),
          ...(channelId ? { channelId } : {}),
        }),
      });
      toast.success(publishAt ? 'Story scheduled' : 'Story posted');
      reset();
      onOpenChange(false);
      onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not post story');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New story</DialogTitle>
          <DialogDescription>Share a temporary text, photo, or video update.</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div
            className={cn(
              'relative flex min-h-36 flex-col items-center justify-center rounded-xl bg-gradient-to-br p-4 text-center text-white',
              gradient,
            )}
          >
            {stickerOverlay ? (
              <span className="mb-1 text-3xl" aria-hidden="true">
                {stickerOverlay}
              </span>
            ) : null}
            {mediaName ? (
              <p className="rounded-full bg-black/40 px-3 py-1 text-xs">{mediaName}</p>
            ) : (
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your update..."
                maxLength={500}
                rows={3}
                className="w-full resize-none bg-transparent text-center text-base font-medium text-white placeholder:text-white/70 focus:outline-none"
              />
            )}
            {musicLabel.trim() ? (
              <p className="mt-2 rounded-full bg-black/30 px-2.5 py-0.5 text-[11px]">
                ♪ {musicLabel.trim()}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {GRADIENTS.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGradient(g)}
                  aria-label={`Theme ${g}`}
                  className={cn(
                    'size-6 rounded-full bg-gradient-to-br ring-offset-2 ring-offset-background',
                    g,
                    gradient === g && 'ring-2 ring-primary',
                  )}
                />
              ))}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-accent">
              {uploading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <ImagePlus className="size-3.5" />
              )}
              <span>{mediaName ? 'Replace media' : 'Photo / Video'}</span>
              <input
                type="file"
                accept="image/*,video/mp4,video/webm,video/quicktime"
                className="sr-only"
                onChange={(e) => void handleFile(e)}
              />
            </label>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {QUICK_STICKERS.map((s) => (
              <button
                key={s || 'none'}
                type="button"
                onClick={() => setStickerOverlay(s)}
                className={cn(
                  'rounded-md border px-2 py-1 text-xs',
                  stickerOverlay === s ? 'border-primary bg-primary/10' : 'border-border',
                )}
              >
                {s || 'No sticker'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Audience</label>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as StoryPrivacy)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="everyone">Everyone</option>
                <option value="contacts">Contacts only</option>
                <option value="close_friends">Close Friends</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Expires after</label>
              <select
                value={ttlHours}
                onChange={(e) => setTtlHours(Number(e.target.value) as 6 | 12 | 24 | 48)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value={6}>6 hours</option>
                <option value={12}>12 hours</option>
                <option value={24}>24 hours</option>
                <option value={48}>48 hours</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Input
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
              placeholder="Album (optional)"
              className="h-9 text-xs"
              maxLength={40}
            />
            <Input
              value={musicLabel}
              onChange={(e) => setMusicLabel(e.target.value)}
              placeholder="Audio mood tag"
              className="h-9 text-xs"
              maxLength={80}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Schedule publish (optional)
            </label>
            <Input
              type="datetime-local"
              value={publishAt}
              onChange={(e) => setPublishAt(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving || uploading}>
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {publishAt ? 'Schedule' : 'Post story'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
