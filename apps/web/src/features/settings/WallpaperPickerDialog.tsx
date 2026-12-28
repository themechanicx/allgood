'use client';

import { useEffect } from 'react';
import { Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useWallpaperStore, WALLPAPER_OPTIONS, type WallpaperId } from '@/stores/wallpaper';

interface WallpaperPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId?: string;
}

export function WallpaperPickerDialog({
  open,
  onOpenChange,
  conversationId,
}: WallpaperPickerDialogProps) {
  const hydrate = useWallpaperStore((s) => s.hydrate);
  const globalWallpaper = useWallpaperStore((s) => s.globalWallpaper);
  const convWallpaper = useWallpaperStore((s) =>
    conversationId ? s.byConv[conversationId] : undefined,
  );
  const setGlobalWallpaper = useWallpaperStore((s) => s.setGlobalWallpaper);
  const setConversationWallpaper = useWallpaperStore((s) => s.setConversationWallpaper);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const active: WallpaperId = convWallpaper ?? globalWallpaper;

  const choose = (id: WallpaperId) => {
    if (conversationId) {
      setConversationWallpaper(conversationId, id);
    } else {
      setGlobalWallpaper(id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Chat Wallpaper</DialogTitle>
          <DialogDescription>
            {conversationId
              ? 'Custom offline wallpaper for this conversation only.'
              : 'Default offline wallpaper for all chats.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          {WALLPAPER_OPTIONS.map((opt) => {
            const selected = active === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => choose(opt.id)}
                className={cn(
                  'relative flex h-20 flex-col justify-end overflow-hidden rounded-2xl border-2 p-2 text-left transition-all',
                  opt.swatchClass,
                  selected ? 'border-[#25D366] ring-2 ring-[#25D366]/30' : 'border-border',
                )}
              >
                {selected ? (
                  <span className="absolute top-2 right-2 inline-flex size-5 items-center justify-center rounded-full bg-[#25D366] text-[#04241a]">
                    <Check className="size-3" aria-hidden="true" />
                  </span>
                ) : null}
                <span className="rounded-md bg-black/45 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
