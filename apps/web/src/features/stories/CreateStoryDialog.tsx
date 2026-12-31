'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { ContactCardDTO, StoryPrivacy } from '@chat/shared';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Mic,
  MoreVertical,
  Palette,
  Send,
  SlidersHorizontal,
  Smile,
  Square,
  Type,
  Users,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
  const [showStickers, setShowStickers] = useState(false);
  const [showAudience, setShowAudience] = useState(false);
  const [showDuration, setShowDuration] = useState(false);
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
    setShowStickers(false);
    setShowAudience(false);
    setShowDuration(false);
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

  const activeFont = FONT_STYLES.find((f) => f.id === fontStyle) ?? FONT_STYLES[0];
  const activeFontClass = activeFont.className;
  const audienceLabel =
    privacy === 'contacts'
      ? 'My contacts'
      : privacy === 'contacts_except'
        ? `Except ${excludedUserIds.length || 'selected'}`
        : privacy === 'only_share_with'
          ? `Only ${allowedUserIds.length || 'selected'}`
          : privacy === 'close_friends'
            ? 'Close Friends'
            : 'Everyone (Channel)';

  const cycleGradient = () => {
    const cur = GRADIENTS.indexOf(gradient);
    setGradient(GRADIENTS[(cur + 1) % GRADIENTS.length]!);
  };

  const cycleFontStyle = () => {
    const cur = FONT_STYLES.findIndex((f) => f.id === fontStyle);
    setFontStyle(FONT_STYLES[(cur + 1) % FONT_STYLES.length]!.id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="inset-0 top-0 left-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-background p-0 text-foreground sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:max-w-[440px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border sm:border-border sm:shadow-2xl"
      >
        {/* Top bar matching reference: Back arrow + Add status + More menu */}
        <header className="flex shrink-0 items-center justify-between px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 sm:pt-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Close"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <ArrowLeft className="size-5" aria-hidden="true" />
            </button>
            <DialogTitle className="truncate text-lg font-semibold tracking-tight text-foreground">
              Add status
            </DialogTitle>
            <DialogDescription className="sr-only">
              Share a status update with text, photos, video, or voice.
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-label="More options"
            aria-expanded={showAdvanced}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <MoreVertical className="size-5" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Scrollable content body */}
          <div className="relay-scroll min-w-0 flex-1 space-y-3.5 overflow-x-hidden overflow-y-auto px-4 pb-4">
            {/* 4-column mode pills: Text, Photo, Video, Voice */}
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => {
                  stopVoiceRecording();
                  clearMedia();
                }}
                className={cn(
                  'inline-flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  kind === 'text'
                    ? 'border-primary bg-primary/12 font-semibold text-primary'
                    : 'border-border bg-card font-medium text-foreground/80 hover:bg-accent',
                )}
              >
                <Type className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Text</span>
              </button>
              <label
                className={cn(
                  'inline-flex h-10 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-xs transition-colors focus-within:outline-2 focus-within:outline-ring',
                  kind === 'image'
                    ? 'border-primary bg-primary/12 font-semibold text-primary'
                    : 'border-border bg-card font-medium text-foreground/80 hover:bg-accent',
                )}
              >
                {uploading && kind !== 'audio' && kind !== 'video' ? (
                  <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <ImageIcon className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void handleFile(e)}
                />
              </label>
              <label
                className={cn(
                  'inline-flex h-10 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-xs transition-colors focus-within:outline-2 focus-within:outline-ring',
                  kind === 'video'
                    ? 'border-primary bg-primary/12 font-semibold text-primary'
                    : 'border-border bg-card font-medium text-foreground/80 hover:bg-accent',
                )}
              >
                <Video className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Video</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="sr-only"
                  onChange={(e) => void handleFile(e)}
                />
              </label>
              <button
                type="button"
                onClick={() => (recording ? stopVoiceRecording() : void startVoiceRecording())}
                className={cn(
                  'inline-flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  kind === 'audio'
                    ? 'border-primary bg-primary/12 font-semibold text-primary'
                    : 'border-border bg-card font-medium text-foreground/80 hover:bg-accent',
                )}
              >
                {recording ? (
                  <Square className="size-3.5 shrink-0 fill-rose-500 text-rose-500" aria-hidden="true" />
                ) : (
                  <Mic className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{recording ? `${recordSec}s` : 'Voice'}</span>
              </button>
            </div>

            {/* Preview Canvas with floating Smile / Palette / Aa buttons */}
            <div
              className={cn(
                'relative flex min-h-[205px] w-full flex-col items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br p-4 pb-14 text-center text-white shadow-sm',
                gradient,
              )}
            >
              {kind === 'image' && mediaPreviewUrl ? (
                <img
                  src={mediaPreviewUrl}
                  alt="Status preview"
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
                    <p className="text-xs text-white/85">Tap Voice above to record (max 30s)</p>
                  )}
                </div>
              ) : null}

              {mediaPreviewUrl ? (
                <button
                  type="button"
                  aria-label="Remove media"
                  onClick={clearMedia}
                  className="absolute top-2.5 right-2.5 inline-flex size-8 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/75"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : null}

              {stickerOverlay ? (
                <span className="mt-1 text-4xl drop-shadow" aria-hidden="true">
                  {stickerOverlay}
                </span>
              ) : null}

              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={kind === 'text' ? 'Type a status...' : 'Add a caption…'}
                maxLength={500}
                rows={kind === 'text' ? 3 : 2}
                className={cn(
                  'mt-2 w-full resize-none bg-transparent text-center text-white placeholder:text-white/65 focus:outline-none',
                  kind === 'text' ? 'text-2xl leading-snug' : 'rounded-xl bg-black/35 px-3 py-1.5 text-sm',
                  activeFontClass,
                )}
              />

              {musicLabel.trim() ? (
                <p className="mt-1.5 rounded-full bg-black/35 px-2.5 py-0.5 text-[11px]">
                  ♪ {musicLabel.trim()}
                </p>
              ) : null}

              {/* Floating canvas icon controls */}
              <div className="absolute bottom-3 left-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStickers((v) => !v)}
                  aria-label="Add emoji sticker"
                  aria-pressed={showStickers}
                  className={cn(
                    'inline-flex size-9 items-center justify-center rounded-full border border-white/25 bg-black/30 text-white backdrop-blur-sm transition-colors hover:bg-black/50',
                    (showStickers || stickerOverlay) && 'border-white/70 bg-black/55',
                  )}
                >
                  <Smile className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={cycleGradient}
                  aria-label="Change background color"
                  title="Change background color"
                  className="inline-flex size-9 items-center justify-center rounded-full border border-white/25 bg-black/30 text-white backdrop-blur-sm transition-colors hover:bg-black/50"
                >
                  <Palette className="size-4" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={cycleFontStyle}
                aria-label={`Change font style (${activeFont.label})`}
                title={`Font: ${activeFont.label}`}
                className="absolute right-3 bottom-3 inline-flex size-9 items-center justify-center rounded-full border border-white/25 bg-black/30 text-xs font-bold text-white backdrop-blur-sm transition-colors hover:bg-black/50"
              >
                Aa
              </button>
            </div>

            {/* Horizontal rounded-square background swatch strip */}
            <div className="relay-scroll flex min-w-0 items-center gap-2.5 overflow-x-auto px-0.5 py-1">
              {GRADIENTS.map((g) => {
                const selected = gradient === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradient(g)}
                    aria-label={`Background ${g}`}
                    aria-pressed={selected}
                    className={cn(
                      'relative size-12 shrink-0 rounded-xl border border-border/50 bg-gradient-to-br transition-transform active:scale-95',
                      g,
                      selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
                    )}
                  >
                    {selected ? (
                      <span className="absolute right-1 bottom-1 inline-flex size-4 items-center justify-center rounded-full bg-white text-neutral-900 shadow-xs">
                        <Check className="size-2.5 stroke-[3]" aria-hidden="true" />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Collapsible sticker picker */}
            {showStickers ? (
              <div className="relay-scroll flex min-w-0 items-center gap-1.5 overflow-x-auto rounded-2xl border border-border bg-card p-2">
                {QUICK_STICKERS.map((s) => (
                  <button
                    key={s || 'none'}
                    type="button"
                    onClick={() => setStickerOverlay(s)}
                    className={cn(
                      'shrink-0 rounded-lg border px-2.5 py-1.5 text-xs transition-colors',
                      stickerOverlay === s
                        ? 'border-primary bg-primary/12 font-semibold text-primary'
                        : 'border-border bg-background text-foreground hover:bg-accent',
                    )}
                  >
                    {s || 'None'}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Card 1: Add media */}
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <label className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent/60">
                <ImagePlus className="size-5 shrink-0 text-foreground/80" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">Add media</p>
                  <p className="truncate text-xs text-muted-foreground">Add photos, videos or GIFs</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm,video/quicktime"
                  className="sr-only"
                  onChange={(e) => void handleFile(e)}
                />
              </label>
            </div>

            {/* Card 2: Grouped Audience + Status duration */}
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              <div>
                <button
                  type="button"
                  onClick={() => setShowAudience((v) => !v)}
                  aria-expanded={showAudience}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent/60"
                >
                  <Users className="size-5 shrink-0 text-foreground/80" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">Audience</p>
                    <p className="truncate text-xs text-muted-foreground">{audienceLabel}</p>
                  </div>
                  <ChevronRight
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-transform',
                      showAudience && 'rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {showAudience ? (
                  <div className="space-y-2.5 border-t border-border/60 bg-background/40 px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'contacts', label: 'My contacts' },
                          { id: 'close_friends', label: 'Close Friends' },
                          { id: 'contacts_except', label: 'Except…' },
                          { id: 'only_share_with', label: 'Only share with…' },
                          ...(channelId ? [{ id: 'everyone', label: 'Everyone (Channel)' }] : []),
                        ] as Array<{ id: StoryPrivacy; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPrivacy(opt.id)}
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs transition-colors',
                            privacy === opt.id
                              ? 'border-primary bg-primary/12 font-semibold text-primary'
                              : 'border-border bg-card text-foreground hover:bg-accent',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {privacy === 'contacts_except' || privacy === 'only_share_with' ? (
                      <div className="relay-scroll max-h-28 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-2.5 text-xs">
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
                                      privacy === 'contacts_except'
                                        ? setExcludedUserIds
                                        : setAllowedUserIds;
                                    setter((prev) =>
                                      e.target.checked
                                        ? Array.from(new Set([...prev, c.userId]))
                                        : prev.filter((id) => id !== c.userId),
                                    );
                                  }}
                                  className="size-3.5 accent-primary"
                                />
                                <span className="truncate text-foreground">{c.name}</span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowDuration((v) => !v)}
                  aria-expanded={showDuration}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent/60"
                >
                  <Clock className="size-5 shrink-0 text-foreground/80" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">Status duration</p>
                    <p className="truncate text-xs text-muted-foreground">{ttlHours} hours</p>
                  </div>
                  <ChevronRight
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-transform',
                      showDuration && 'rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {showDuration ? (
                  <div className="flex flex-wrap gap-1.5 border-t border-border/60 bg-background/40 px-4 py-3">
                    {([6, 12, 24, 48] as const).map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setTtlHours(h)}
                        className={cn(
                          'rounded-full border px-3 py-1 text-xs transition-colors',
                          ttlHours === h
                            ? 'border-primary bg-primary/12 font-semibold text-primary'
                            : 'border-border bg-card text-foreground hover:bg-accent',
                        )}
                      >
                        {h} hours
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Card 3: Other options */}
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                aria-expanded={showAdvanced}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent/60"
              >
                <SlidersHorizontal className="size-5 shrink-0 text-foreground/80" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">Other options</p>
                  <p className="truncate text-xs text-muted-foreground">
                    Advanced settings (album, music, mentions, schedule)
                  </p>
                </div>
                <ChevronRight
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    showAdvanced && 'rotate-90',
                  )}
                  aria-hidden="true"
                />
              </button>

              {showAdvanced ? (
                <div className="space-y-2.5 border-t border-border/60 bg-background/40 px-4 py-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      value={albumName}
                      onChange={(e) => setAlbumName(e.target.value)}
                      placeholder="Album (optional)"
                      className="h-9 min-w-0 text-xs"
                      maxLength={40}
                    />
                    <select
                      value={musicLabel}
                      onChange={(e) => setMusicLabel(e.target.value)}
                      aria-label="Status music clip"
                      className="h-9 min-w-0 rounded-md border border-input bg-card px-2 text-xs text-foreground"
                    >
                      <option value="">No music clip</option>
                      <option value="Sunset Chill">♪ Sunset Chill</option>
                      <option value="Lo-Fi Pulse">♪ Lo-Fi Pulse</option>
                      <option value="Acoustic Spark">♪ Acoustic Spark</option>
                    </select>
                  </div>
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/50 py-2 text-xs font-medium text-primary transition-colors hover:bg-primary/5">
                    <ImagePlus className="size-3.5" aria-hidden="true" />
                    <span>Create 2–4 photo collage</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={handleCollageFiles}
                    />
                  </label>
                  {!channelId && contacts.length > 0 ? (
                    <div className="relay-scroll max-h-24 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-2.5 text-xs">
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
                          <span className="truncate text-foreground">{c.name}</span>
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
                      className="h-9 min-w-0 text-xs"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Sticky bottom bar with right-aligned primary Post status pill */}
          <div className="flex shrink-0 items-center justify-end border-t border-border/60 bg-background/95 px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] backdrop-blur-sm">
            <Button
              type="submit"
              disabled={saving || uploading}
              className="h-11 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-md transition-colors hover:bg-primary-hover"
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-4" aria-hidden="true" />
              )}
              <span>{publishAt ? 'Schedule status' : 'Post status'}</span>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
