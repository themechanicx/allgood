'use client';

import type { LinkPreviewDTO } from '@chat/shared';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { safeExternalUrl } from '@/lib/safeUrl';
import { cn } from '@/lib/utils';

const URL_RE = /https?:\/\/[^\s<>()]+/i;

export function extractFirstHttpUrl(text: string): string | null {
  const match = URL_RE.exec(text);
  if (!match) return null;
  const cleaned = match[0].replace(/[.,;!?]+$/, '');
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname.endsWith('.local') ||
      /^127\.|^10\.|^192\.168\./.test(parsed.hostname)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function LinkPreviewCard({ text, isOwn }: { text: string; isOwn: boolean }) {
  const url = extractFirstHttpUrl(text);
  const { data } = useQuery<LinkPreviewDTO | null>({
    queryKey: ['link-preview', url],
    queryFn: async () => {
      if (!url) return null;
      try {
        return await apiFetch<LinkPreviewDTO>(
          `/api/link-preview?url=${encodeURIComponent(url)}`,
        );
      } catch {
        return null;
      }
    },
    enabled: Boolean(url),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const safeHref = data?.url ? safeExternalUrl(data.url) : null;
  if (!url || !data || !data.title || !safeHref) return null;

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'mt-1.5 flex max-w-[300px] overflow-hidden rounded-xl border text-left text-xs transition-opacity hover:opacity-90',
        isOwn
          ? 'border-[#075E54]/20 bg-black/6 dark:border-white/15 dark:bg-black/20'
          : 'border-border bg-muted/70',
      )}
    >
      {data.image ? (
        <img
          src={data.image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-auto w-16 shrink-0 object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
      ) : null}
      <div className="min-w-0 flex-1 space-y-0.5 px-2.5 py-2">
        {data.siteName ? (
          <p className="flex items-center gap-1 truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <span className="truncate">{data.siteName}</span>
            <ExternalLink className="size-2.5 shrink-0" aria-hidden="true" />
          </p>
        ) : null}
        <p className="line-clamp-1 font-semibold text-foreground">{data.title}</p>
        {data.description ? (
          <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
            {data.description}
          </p>
        ) : null}
      </div>
    </a>
  );
}
