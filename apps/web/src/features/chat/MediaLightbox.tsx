'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface MediaLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  name: string;
  mime: string;
}

export function MediaLightbox({ open, onOpenChange, url, name, mime }: MediaLightboxProps) {
  const isPdf = mime === 'application/pdf';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm" />
        <DialogPrimitive.Content className="fixed inset-0 z-50 flex flex-col focus:outline-none">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-black/60 px-4 text-white">
            <DialogPrimitive.Title className="truncate text-sm font-medium">
              {name}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              Preview attachment {name}
            </DialogPrimitive.Description>
            <div className="flex items-center gap-1.5">
              <Button asChild variant="ghost" size="icon" className="text-white hover:bg-white/15">
                <a href={url} download={name} target="_blank" rel="noopener noreferrer" aria-label="Download file">
                  <Download className="size-4.5" aria-hidden="true" />
                </a>
              </Button>
              <DialogPrimitive.Close
                aria-label="Close preview"
                className="inline-flex size-10 items-center justify-center rounded-lg text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X className="size-5" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center p-4">
            {isPdf ? (
              <iframe
                src={url}
                title={name}
                sandbox="allow-same-origin"
                referrerPolicy="no-referrer"
                className="h-full w-full max-w-5xl rounded-lg border border-white/10 bg-white"
              />
            ) : (
              <img
                src={url}
                alt={name}
                className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
              />
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
