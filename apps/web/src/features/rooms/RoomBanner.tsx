'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Flame } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface RoomBannerProps {
  roomCode: string;
  expiresAt: string | null;
}

function formatRemaining(expiresAt: string | null): string {
  if (!expiresAt) return 'Active';
  const ms = Date.parse(expiresAt) - Date.now();
  if (ms <= 0) return 'Expired';
  const totalMin = Math.ceil(ms / 60_000);
  if (totalMin >= 60) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${m}m left`;
  }
  return `${totalMin}m left`;
}

export function RoomBanner({ roomCode, expiresAt }: RoomBannerProps) {
  const [label, setLabel] = useState(() => formatRemaining(expiresAt));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setLabel(formatRemaining(expiresAt));
    const timer = setInterval(() => setLabel(formatRemaining(expiresAt)), 30_000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const handleCopy = async () => {
    const url = `${window.location.origin}/room/${roomCode}`;
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-primary/25 bg-primary/10 px-3 py-1.5 text-xs sm:px-4">
      <div className="flex min-w-0 items-center gap-1.5 text-foreground">
        <Flame className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate font-medium">
          Instant Room <span className="font-mono text-primary">{roomCode}</span>
        </span>
        <span className="hidden text-muted-foreground sm:inline">· {label}</span>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => void handleCopy()}
        className="h-7 shrink-0 gap-1 px-2 text-xs text-primary hover:bg-primary/15"
      >
        {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
    </div>
  );
}
