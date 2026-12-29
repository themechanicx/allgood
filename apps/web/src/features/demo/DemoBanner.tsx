'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Clock, Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/stores/auth';
import { buildSameBrowserFriendUrl } from './demoApi';

export function DemoBanner() {
  const user = useAuth((s) => s.user);
  const friendLoginUrl = useAuth((s) => s.friendLoginUrl);

  const [copied, setCopied] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef('');

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!user?.isDemo) {
    return null;
  }

  const announce = (baseMessage: string) => {
    const nextMessage =
      baseMessage === lastAnnouncementRef.current ? `${baseMessage}\u00A0` : baseMessage;
    lastAnnouncementRef.current = nextMessage;
    setAnnouncement(nextMessage);
  };

  const handleOpenFriend = () => {
    if (!friendLoginUrl) return;
    // Intentionally omit 'noopener' so Tab B retains window.opener and tab=1 is also appended.
    window.open(buildSameBrowserFriendUrl(friendLoginUrl), '_blank');
  };

  const handleCopyLink = async () => {
    if (!friendLoginUrl) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(friendLoginUrl);
      setCopied(true);
      announce('Copied friend link');
    } catch {
      setCopied(false);
      announce('Copy failed');
      toast.error('Unable to copy link. Please use Open Friend in New Tab instead.');
    }

    timerRef.current = setTimeout(() => {
      setCopied(false);
      setAnnouncement('');
    }, 2000);
  };

  return (
    <div
      id="demo-banner-slot"
      role="region"
      aria-label="Demo session"
      data-friend-url={friendLoginUrl ?? undefined}
      className="flex min-h-9 w-full shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-border bg-muted/85 py-1.5 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] text-xs text-foreground sm:pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1rem,env(safe-area-inset-left))]"
    >
      <div className="flex min-w-0 items-center gap-2 font-medium">
        <Clock
          className="size-3.5 shrink-0 text-primary"
          aria-hidden="true"
        />
        <span>
          {friendLoginUrl
            ? 'Demo mode · data deleted after 24h'
            : 'Demo Friend · data deleted after 24h'}
        </span>
      </div>

      {friendLoginUrl ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenFriend}
            className="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-border-strong bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-11"
          >
            <span>Open Friend in New Tab</span>
            <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-border-strong bg-transparent px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-11"
          >
            {copied ? (
              <Check className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy Link'}</span>
          </button>

          <span role="status" className="sr-only">
            {announcement}
          </span>
        </div>
      ) : null}
    </div>
  );
}
