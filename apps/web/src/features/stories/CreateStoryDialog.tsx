'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { ContactCardDTO, StoryPrivacy } from '@chat/shared';
import { ChevronDown, ImagePlus, Loader2, Mic, Square, Type, X } from 'lucide-react';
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
  'from-[#042B26] to-[#075E54]',
  'from-emerald-600 to-teal-700',
  'from-sky-600 to-indigo-700',
  'from-violet-600 to-fuchsia-700',
  'from-amber-500 to-rose-600',
  'from-cyan-600 to-emerald-700',
  'from-rose-600 to-pink-700',
  'from-zinc-800 to-neutral-950',
];

const FONT_STYLES = [
  { id: 'sans', label: 'Clean', className: 'font-sans font-semibold' },
  { id: 'bold', label: 'Bold', className: 'font-sans font-extrabold tracking-tight' },
  { id: 'serif', label: 'Serif', className: 'font-serif italic' },
  { id: 'mono', label: 'Mono', className: 'font-mono text-sm' },
] as const;

const QUICK_STICKERS = ['', '🔥', '✨', '🎉', '❤️', '🚀', '☕', '🎯', '🌟', '🙌'];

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
  const [kind, setKind] = useState<'text' | 'image' | 'video' | 'audio'>('text');
  const [text, setText] = useState('');
  const [gradient, setGradient] = useState(GRADIENTS[0]!);
  const [fontStyle, setFontStyle] = useState<(typeof FONT_STYLES)[number]['id']>('sans');
  const [privacy, setPrivacy] = useState<StoryPrivacy>(channelId ? 'everyone' : 'contacts');
  const [excludedUserIds, setExcludedUserIds] = useState<string[]>([]);
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>([]);
  const [mentionedUserIds, setMentionedUserIds] = useState<string[]>([]);
  const [contacts, setContacts] = useState<ContactCardDTO[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartRef = useRef(0);
  const [ttlHours, setTtlHours] = useState<6 | 12 | 24 | 48>(24);
  const [stickerOverlay, setStickerOverlay] = useState('');
  const [musicLabel, setMusicLabel] = useState('');
  const [albumName, setAlbumName] = useState('');
  const [publishAt, setPublishAt] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [mediaKey, setMediaKey] = useState('');
  const [mediaMime, setMediaMime] = useState('');
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    return () => {
      if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recorderRef.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, [mediaPreviewUrl]);

  useEffect(() => {
    if (!open || channelId) return;
    void apiFetch<ContactCardDTO[]>('/api/contacts')
      .then(setContacts)
      .catch(() => setContacts([]));
  }, [open, channelId]);

  const handleCollageFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 4);
    e.target.value = '';
    if (files.length < 2) {
      toast.error('Select 2 to 4 photos for a collage');
      return;
    }
    setUploading(true);
    void Promise.all(
      files.map(
        (f) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const url = URL.createObjectURL(f);
            const img = new Image();
            img.onload = () => {
              URL.revokeObjectURL(url);
              resolve(img);
            };
            img.onerror = () => {
              URL.revokeObjectURL(url);
              reject(new Error('Failed to load image'));
            };
            img.src = url;
          }),
      ),
    )
      .then(async (imgs) => {
        const size = 900;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#042B26';
        ctx.fillRect(0, 0, size, size);
        const cells =
          imgs.length === 2
            ? [
                [0, 0, size / 2 - 4, size],
                [size / 2 + 4, 0, size / 2 - 4, size],
              ]
            : imgs.length === 3
              ? [
                  [0, 0, size / 2 - 4, size],
                  [size / 2 + 4, 0, size / 2 - 4, size / 2 - 4],
                  [size / 2 + 4, size / 2 + 4, size / 2 - 4, size / 2 - 4],
                ]
              : [
                  [0, 0, size / 2 - 4, size / 2 - 4],
                  [size / 2 + 4, 0, size / 2 - 4, size / 2 - 4],
                  [0, size / 2 + 4, size / 2 - 4, size / 2 - 4],
                  [size / 2 + 4, size / 2 + 4, size / 2 - 4, size / 2 - 4],
                ];
        imgs.forEach((img, idx) => {
          const [cx, cy, cw, ch] = cells[idx]!;
          const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
          const sw = cw / scale;
          const sh = ch / scale;
          const sx = (img.naturalWidth - sw) / 2;
          const sy = (img.naturalHeight - sh) / 2;
          ctx.drawImage(img, sx, sy, sw, sh, cx, cy, cw, ch);
        });
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88));
        if (!blob) return;
        const file = new File([blob], `collage-${Date.now()}.jpg`, { type: 'image/jpeg' });
        const localUrl = URL.createObjectURL(blob);
        const uploaded = await uploadFile(file, 'attachment');
        if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
        setMediaPreviewUrl(localUrl);
        setMediaKey(uploaded.key);
        setMediaMime(uploaded.mime);
        setKind('image');
        toast.success(`Collage created (${imgs.length} photos)`);
      })
      .catch(() => toast.error('Could not build collage'))
      .finally(() => setUploading(false));
  };

  const stopVoiceRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (rec && rec.state !== 'inactive') rec.stop();
  };

  const startVoiceRecording = async () => {
    if (recording || recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Voice recording is not supported in this browser');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
        const elapsedSec = Math.max(1, Math.min(30, Math.round((Date.now() - recordStartRef.current) / 1000)));
        if (chunksRef.current.length === 0) return;
        const baseMime = (rec.mimeType || 'audio/webm').split(';')[0]!;
        const ext = baseMime.includes('mp4') ? 'm4a' : baseMime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type: baseMime });
        const file = new File([blob], `voice-status-${Date.now()}.${ext}`, { type: baseMime });
        chunksRef.current = [];
        setUploading(true);
        const localUrl = URL.createObjectURL(blob);
        void uploadFile(file, 'voice', undefined, elapsedSec)
          .then((uploaded) => {
            if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
            setMediaPreviewUrl(localUrl);
            setMediaKey(uploaded.key);
            setMediaMime(uploaded.mime);
            setKind('audio');
          })
          .catch((err) => {
            URL.revokeObjectURL(localUrl);
            toast.error(err instanceof Error ? err.message : 'Upload failed');
          })
          .finally(() => setUploading(false));
      };
      recorderRef.current = rec;
      recordStartRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);
      setKind('audio');
      rec.start();
      recordTimerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartRef.current) / 1000);
        setRecordSec(secs);
        if (secs >= 30) stopVoiceRecording();
      }, 400);
    } catch {
      toast.error('Could not access microphone');
    }
  };

  const clearMedia = () => {
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    setMediaPreviewUrl('');
    setMediaKey('');
    setMediaMime('');
    setKind('text');
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const localUrl = URL.createObjectURL(file);
      const uploaded = await uploadFile(file, 'attachment');
      if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
      setMediaPreviewUrl(localUrl);
      setMediaKey(uploaded.key);
      setMediaMime(uploaded.mime);
      setKind(uploaded.mime.startsWith('video/') ? 'video' : 'image');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const reset = () => {
    stopVoiceRecording();
    clearMedia();
    setText('');
    setStickerOverlay('');
    setMusicLabel('');
    setAlbumName('');
    setPublishAt('');
    setTtlHours(24);
    setPrivacy(channelId ? 'everyone' : 'contacts');
    setExcludedUserIds([]);
    setAllowedUserIds([]);
    setMentionedUserIds([]);
    setShowAdvanced(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (kind === 'text' && !text.trim()) {
      toast.error('Write something for your story');
      return;
    }
    if ((kind === 'image' || kind === 'video' || kind === 'audio') && !mediaKey) {
      toast.error(kind === 'audio' ? 'Record a voice status first' : 'Upload a photo or video first');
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
          ...(privacy === 'contacts_except' ? { excludedUserIds } : {}),
          ...(privacy === 'only_share_with' ? { allowedUserIds } : {}),
          ...(mentionedUserIds.length > 0 ? { mentionedUserIds } : {}),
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

  const activeFontClass = FONT_STYLES.find((f) => f.id === fontStyle)?.className ?? 'font-sans';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New story</DialogTitle>
          <DialogDescription>Share a status update with text, photos, or video.</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {/* Mode selector */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
            <button
              type="button"
              onClick={() => {
                stopVoiceRecording();
                clearMedia();
              }}
              className={cn(
                'inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors',
                kind === 'text' ? 'bg-background text-primary shadow-xs' : 'text-muted-foreground',
              )}
            >
              <Type className="size-3.5" aria-hidden="true" />
              Text
            </button>
            <label
              className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors',
                kind === 'image' || kind === 'video' ? 'bg-background text-primary shadow-xs' : 'text-muted-foreground',
              )}
            >
              {uploading && kind !== 'audio' ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ImagePlus className="size-3.5" aria-hidden="true" />
              )}
              <span>Media</span>
              <input
                type="file"
                accept="image/*,video/mp4,video/webm,video/quicktime"
                className="sr-only"
                onChange={(e) => void handleFile(e)}
              />
            </label>
            <button
              type="button"
              onClick={() => (recording ? stopVoiceRecording() : void startVoiceRecording())}
              className={cn(
                'inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors',
                kind === 'audio' ? 'bg-background text-primary shadow-xs' : 'text-muted-foreground',
              )}
            >
              {recording ? (
                <Square className="size-3 fill-rose-500 text-rose-500" aria-hidden="true" />
              ) : (
                <Mic className="size-3.5" aria-hidden="true" />
              )}
              <span>{recording ? `${recordSec}s/30s` : 'Voice'}</span>
            </button>
          </div>

          {/* Live Preview Canvas */}
          <div
            className={cn(
              'relative flex min-h-48 flex-col items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-center text-white shadow-inner',
              gradient,
            )}
          >
            {kind === 'image' && mediaPreviewUrl ? (
              <img
                src={mediaPreviewUrl}
                alt="Story preview"
                className="max-h-56 w-full rounded-xl object-contain"
              />
            ) : kind === 'video' && mediaPreviewUrl ? (
              <video
                src={mediaPreviewUrl}
                controls
                muted
                playsInline
                className="max-h-56 w-full rounded-xl"
              />
            ) : kind === 'audio' ? (
              <div className="flex w-full max-w-[260px] flex-col items-center gap-2 rounded-xl bg-black/35 p-3">
                {recording ? (
                  <p className="flex items-center gap-2 text-xs font-semibold">
                    <span className="size-2 animate-pulse rounded-full bg-rose-500" aria-hidden="true" />
                    Recording voice status… {recordSec}s / 30s
                  </p>
                ) : mediaPreviewUrl ? (
                  <audio src={mediaPreviewUrl} controls className="w-full" />
                ) : (
                  <p className="text-xs text-white/80">Tap Voice above to record (max 30s)</p>
                )}
              </div>
            ) : null}

            {mediaPreviewUrl ? (
              <button
                type="button"
                aria-label="Remove media"
                onClick={clearMedia}
                className="absolute top-2.5 right-2.5 inline-flex size-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}

            {stickerOverlay ? (
              <span className="mt-1 text-3xl drop-shadow" aria-hidden="true">
                {stickerOverlay}
              </span>
            ) : null}

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={kind === 'text' ? 'Type your update...' : 'Add a caption…'}
              maxLength={500}
              rows={kind === 'text' ? 3 : 2}
              className={cn(
                'mt-2 w-full resize-none bg-transparent text-center text-white placeholder:text-white/70 focus:outline-none',
                kind === 'text' ? 'text-lg' : 'rounded-xl bg-black/35 px-3 py-1.5 text-sm',
                activeFontClass,
              )}
            />

            {musicLabel.trim() ? (
              <p className="mt-1.5 rounded-full bg-black/35 px-2.5 py-0.5 text-[11px]">
                ♪ {musicLabel.trim()}
              </p>
            ) : null}
          </div>

          {/* Gradients & Font styles */}
          {kind === 'text' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {GRADIENTS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradient(g)}
                    aria-label={`Theme ${g}`}
                    className={cn(
                      'size-5 rounded-full bg-gradient-to-br ring-offset-2 ring-offset-background',
                      g,
                      gradient === g && 'ring-2 ring-primary',
                    )}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1">
                {FONT_STYLES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFontStyle(f.id)}
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-[11px]',
                      fontStyle === f.id
                        ? 'border-primary bg-accent font-semibold text-primary'
                        : 'border-border text-muted-foreground',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Sticker bar */}
          <div className="relay-scroll flex items-center gap-1 overflow-x-auto pb-0.5">
            {QUICK_STICKERS.map((s) => (
              <button
                key={s || 'none'}
                type="button"
                onClick={() => setStickerOverlay(s)}
                className={cn(
                  'shrink-0 rounded-lg border px-2 py-1 text-xs',
                  stickerOverlay === s ? 'border-primary bg-accent text-primary' : 'border-border',
                )}
              >
                {s || 'None'}
              </button>
            ))}
          </div>

          {/* Privacy + Expiry */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Audience</label>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as StoryPrivacy)}
                className="h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
              >
                <option value="contacts">My contacts</option>
                <option value="contacts_except">My contacts except…</option>
                <option value="only_share_with">Only share with…</option>
                <option value="close_friends">Close Friends</option>
                {channelId ? <option value="everyone">Everyone (Channel)</option> : null}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">Expires after</label>
              <select
                value={ttlHours}
                onChange={(e) => setTtlHours(Number(e.target.value) as 6 | 12 | 24 | 48)}
                className="h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
              >
                <option value={6}>6 hours</option>
                <option value={12}>12 hours</option>
                <option value={24}>24 hours</option>
                <option value={48}>48 hours</option>
              </select>
            </div>
          </div>

          {privacy === 'contacts_except' || privacy === 'only_share_with' ? (
            <div className="relay-scroll max-h-28 space-y-1 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2 text-xs">
              <p className="font-medium text-muted-foreground">
                {privacy === 'contacts_except'
                  ? 'Hide this status from:'
                  : 'Share this status only with:'}
              </p>
              {contacts.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No saved contacts yet.</p>
              ) : (
                contacts.map((c) => {
                  const list = privacy === 'contacts_except' ? excludedUserIds : allowedUserIds;
                  const checked = list.includes(c.userId);
                  return (
                    <label key={c.userId} className="flex cursor-pointer items-center gap-2 py-0.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const setter =
                            privacy === 'contacts_except' ? setExcludedUserIds : setAllowedUserIds;
                          setter((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, c.userId]))
                              : prev.filter((id) => id !== c.userId),
                          );
                        }}
                        className="size-3.5 accent-[#075E54]"
                      />
                      <span className="truncate text-foreground">{c.name}</span>
                    </label>
                  );
                })
              )}
            </div>
          ) : null}

          {/* Collapsible Advanced */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronDown
              className={cn('size-3.5 transition-transform', showAdvanced && 'rotate-180')}
              aria-hidden="true"
            />
            More options (album, mood tag, schedule)
          </button>

          {showAdvanced ? (
            <div className="space-y-2 rounded-xl border border-border/70 bg-muted/30 p-3">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={albumName}
                  onChange={(e) => setAlbumName(e.target.value)}
                  placeholder="Album (optional)"
                  className="h-9 text-xs"
                  maxLength={40}
                />
                <select
                  value={musicLabel}
                  onChange={(e) => setMusicLabel(e.target.value)}
                  aria-label="Status music clip"
                  className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">No music clip</option>
                  <option value="Sunset Chill">♪ Sunset Chill</option>
                  <option value="Lo-Fi Pulse">♪ Lo-Fi Pulse</option>
                  <option value="Acoustic Spark">♪ Acoustic Spark</option>
                </select>
              </div>
              <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/50 py-1.5 text-xs font-medium text-primary hover:bg-primary/5">
                <ImagePlus className="size-3.5" />
                Create 2–4 photo collage
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={handleCollageFiles}
                />
              </label>
              {!channelId && contacts.length > 0 ? (
                <div className="relay-scroll max-h-24 space-y-1 overflow-y-auto rounded-lg border border-border bg-background p-2 text-xs">
                  <p className="font-medium text-muted-foreground">Privately @mention contacts:</p>
                  {contacts.map((c) => (
                    <label key={c.userId} className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={mentionedUserIds.includes(c.userId)}
                        onChange={(e) =>
                          setMentionedUserIds((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, c.userId]))
                              : prev.filter((id) => id !== c.userId),
                          )
                        }
                        className="size-3.5 accent-primary"
                      />
                      <span className="truncate">{c.name}</span>
                    </label>
                  ))}
                </div>
              ) : null}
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
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saving || uploading}
              className="bg-[#075E54] text-white hover:bg-[#054c44] dark:bg-[#179c67] dark:text-[#041913]"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {publishAt ? 'Schedule' : 'Post story'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
