'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import type { StickerDTO } from '@chat/shared';
import { ImagePlus } from 'lucide-react';
import { toast } from 'sonner';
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

const CUSTOM_KEY = 'relay:custom-stickers';

const STICKER_PACKS: Array<{ id: string; name: string; items: StickerDTO[] }> = [
  {
    id: 'reactions',
    name: 'Reactions',
    items: [
      { packId: 'reactions', stickerId: 'wave', emoji: '👋', label: 'Hey' },
      { packId: 'reactions', stickerId: 'thumbs', emoji: '👍', label: 'Nice' },
      { packId: 'reactions', stickerId: 'heart', emoji: '❤️', label: 'Love' },
      { packId: 'reactions', stickerId: 'laugh', emoji: '😂', label: 'Haha' },
      { packId: 'reactions', stickerId: 'fire', emoji: '🔥', label: 'Fire' },
      { packId: 'reactions', stickerId: 'clap', emoji: '👏', label: 'Applause' },
      { packId: 'reactions', stickerId: 'party', emoji: '🎉', label: 'Celebrate' },
      { packId: 'reactions', stickerId: 'hundred', emoji: '💯', label: '100%' },
    ],
  },
  {
    id: 'vibes',
    name: 'Vibes',
    items: [
      { packId: 'vibes', stickerId: 'coffee', emoji: '☕', label: 'Coffee' },
      { packId: 'vibes', stickerId: 'rocket', emoji: '🚀', label: 'Ship it' },
      { packId: 'vibes', stickerId: 'spark', emoji: '✨', label: 'Magic' },
      { packId: 'vibes', stickerId: 'cool', emoji: '😎', label: 'Cool' },
      { packId: 'vibes', stickerId: 'think', emoji: '🤔', label: 'Thinking' },
      { packId: 'vibes', stickerId: 'sleep', emoji: '😴', label: 'Goodnight' },
      { packId: 'vibes', stickerId: 'pray', emoji: '🙏', label: 'Thanks' },
      { packId: 'vibes', stickerId: 'check', emoji: '✅', label: 'Done' },
    ],
  },
  {
    id: 'animated',
    name: 'Animated',
    items: [
      { packId: 'animated', stickerId: 'bounce-heart', emoji: '💖', label: 'Love Pulse' },
      { packId: 'animated', stickerId: 'spin-star', emoji: '🌟', label: 'Sparkle' },
      { packId: 'animated', stickerId: 'pop-fire', emoji: '🔥', label: 'Blaze' },
      { packId: 'animated', stickerId: 'pop-party', emoji: '🥳', label: 'Party' },
    ],
  },
];

interface StickerPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (sticker: StickerDTO) => void;
  onSendImageFile?: (file: File) => void;
}

export function StickerPickerDialog({
  open,
  onOpenChange,
  onSelect,
  onSendImageFile,
}: StickerPickerDialogProps) {
  const [packId, setPackId] = useState<string>('reactions');
  const [gifQuery, setGifQuery] = useState('');
  const [gifConfigured, setGifConfigured] = useState<boolean | null>(null);
  const [gifItems, setGifItems] = useState<Array<{ id: string; title: string; url: string }>>([]);
  const [customCaption, setCustomCaption] = useState('');
  const [customStickers, setCustomStickers] = useState<Array<{ id: string; dataUrl: string; label: string }>>([]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(CUSTOM_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setCustomStickers(
            parsed.filter(
              (item): item is { id: string; dataUrl: string; label: string } =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as { id?: unknown }).id === 'string' &&
                typeof (item as { label?: unknown }).label === 'string' &&
                typeof (item as { dataUrl?: unknown }).dataUrl === 'string' &&
                /^data:image\/(png|jpeg|webp|gif);base64,/i.test(
                  (item as { dataUrl: string }).dataUrl,
                ),
            ),
          );
        }
      }
    } catch {
      // Ignore storage parse error.
    }
  }, [open]);

  useEffect(() => {
    if (!open || packId !== 'gifs') return;
    const t = setTimeout(() => {
      void apiFetch<{ configured: boolean; items: Array<{ id: string; title: string; url: string }> }>(
        `/api/gifs/search?q=${encodeURIComponent(gifQuery)}`,
      )
        .then((res) => {
          setGifConfigured(res.configured);
          setGifItems(res.items);
        })
        .catch(() => setGifConfigured(false));
    }, 300);
    return () => clearTimeout(t);
  }, [open, packId, gifQuery]);

  const handleCreateCustom = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.beginPath();
      ctx.arc(256, 256, 240, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      const s = Math.max(512 / img.naturalWidth, 512 / img.naturalHeight);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      ctx.drawImage(img, (512 - dw) / 2, (512 - dh) / 2, dw, dh);
      if (customCaption.trim()) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(0, 390, 512, 90);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 42px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(customCaption.trim().slice(0, 18), 256, 448);
      }
      URL.revokeObjectURL(url);
      const dataUrl = c.toDataURL('image/webp', 0.85);
      const entry = {
        id: `cs-${Date.now()}`,
        dataUrl,
        label: customCaption.trim() || 'Custom sticker',
      };
      const next = [entry, ...customStickers].slice(0, 12);
      setCustomStickers(next);
      try {
        window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota.
      }
      if (onSendImageFile) {
        c.toBlob(
          (blob) => {
            if (!blob) return;
            onSendImageFile(new File([blob], `sticker-${Date.now()}.webp`, { type: 'image/webp' }));
            onOpenChange(false);
          },
          'image/webp',
          0.85,
        );
      } else {
        toast.success('Sticker saved');
      }
      setCustomCaption('');
    };
    img.src = url;
  };

  const activePack = STICKER_PACKS.find((p) => p.id === packId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Stickers &amp; GIFs</DialogTitle>
          <DialogDescription>Send stickers, animated packs, GIFs, or make your own.</DialogDescription>
        </DialogHeader>

        <div className="relay-scroll flex gap-1 overflow-x-auto pb-1">
          {[...STICKER_PACKS.map((p) => ({ id: p.id, name: p.name })), { id: 'gifs', name: 'GIFs' }, { id: 'create', name: 'Create' }].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPackId(tab.id)}
              className={cn(
                'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                packId === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.name}
            </button>
          ))}
        </div>

        {activePack ? (
          <div className="grid grid-cols-4 gap-2 pt-1">
            {activePack.items.map((sticker) => (
              <button
                key={sticker.stickerId}
                type="button"
                aria-label={`Send ${sticker.label} sticker`}
                title={sticker.label}
                onClick={() => {
                  onSelect(sticker);
                  onOpenChange(false);
                }}
                className="flex flex-col items-center justify-center gap-0.5 rounded-xl border border-transparent p-2 transition-colors hover:border-border hover:bg-accent"
              >
                <span className={cn('text-3xl leading-none', activePack.id === 'animated' && 'animate-bounce')}>
                  {sticker.emoji}
                </span>
                <span className="truncate text-[10px] text-muted-foreground">{sticker.label}</span>
              </button>
            ))}
          </div>
        ) : packId === 'gifs' ? (
          <div className="space-y-2.5">
            <Input
              value={gifQuery}
              onChange={(e) => setGifQuery(e.target.value)}
              placeholder="Search GIFs…"
              className="h-8 text-xs"
            />
            {gifConfigured === false ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                Cloud GIF search requires <code className="font-mono">TENOR_API_KEY</code> on the server. Use Animated stickers in the meantime.
              </p>
            ) : gifItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No GIF results.</p>
            ) : (
              <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto">
                {gifItems.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      onSelect({
                        packId: 'gif',
                        stickerId: g.id,
                        emoji: '🎞️',
                        label: `${g.title} (${g.url})`,
                      });
                      onOpenChange(false);
                    }}
                    className="overflow-hidden rounded-lg border border-border"
                  >
                    <img src={g.url} alt={g.title} className="h-24 w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <Input
              value={customCaption}
              onChange={(e) => setCustomCaption(e.target.value)}
              placeholder="Optional caption on sticker"
              maxLength={18}
              className="h-8 text-xs"
            />
            <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 text-xs font-medium text-primary hover:bg-primary/10">
              <ImagePlus className="size-4" />
              Pick photo to create circular sticker
              <input type="file" accept="image/*" className="sr-only" onChange={handleCreateCustom} />
            </label>
            {customStickers.length > 0 ? (
              <div className="grid grid-cols-4 gap-2">
                {customStickers.map((cs) => (
                  <button
                    key={cs.id}
                    type="button"
                    onClick={() => {
                      if (!onSendImageFile) return;
                      void fetch(cs.dataUrl)
                        .then((r) => r.blob())
                        .then((blob) => {
                          onSendImageFile(new File([blob], `${cs.id}.webp`, { type: 'image/webp' }));
                          onOpenChange(false);
                        });
                    }}
                    className="overflow-hidden rounded-xl border border-border p-1"
                  >
                    <img src={cs.dataUrl} alt={cs.label} className="size-full rounded-full object-cover" />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
