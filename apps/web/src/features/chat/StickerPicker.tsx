'use client';

import { useState } from 'react';
import type { StickerDTO } from '@chat/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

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
];

interface StickerPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (sticker: StickerDTO) => void;
}

export function StickerPickerDialog({ open, onOpenChange, onSelect }: StickerPickerDialogProps) {
  const [packId, setPackId] = useState(STICKER_PACKS[0]!.id);
  const activePack = STICKER_PACKS.find((p) => p.id === packId) ?? STICKER_PACKS[0]!;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Stickers</DialogTitle>
          <DialogDescription>Send a quick sticker to the chat.</DialogDescription>
        </DialogHeader>

        <div className="flex gap-1.5">
          {STICKER_PACKS.map((pack) => (
            <button
              key={pack.id}
              type="button"
              onClick={() => setPackId(pack.id)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                pack.id === activePack.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:text-foreground',
              )}
            >
              {pack.name}
            </button>
          ))}
        </div>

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
              <span className="text-3xl leading-none">{sticker.emoji}</span>
              <span className="text-[10px] text-muted-foreground">{sticker.label}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
