'use client';

import { useState } from 'react';
import type { MiniAppDTO, MiniAppLaunchDTO } from '@chat/shared';
import { useQuery } from '@tanstack/react-query';
import { AppWindow, Bot, Briefcase, Loader2, Radio, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NearbyDropDialog } from '@/features/nearby/NearbyDropDialog';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { MiniAppRunnerModal } from './MiniAppRunnerModal';

type AppsTab = 'for_you' | 'installed' | 'tools';

export function AppsPanel({ onOpenStudio }: { onOpenStudio: () => void }) {
  const [tab, setTab] = useState<AppsTab>('for_you');
  const [activeLaunch, setActiveLaunch] = useState<MiniAppLaunchDTO | null>(null);
  const [nearbyOpen, setNearbyOpen] = useState(false);

  const { data: miniApps = [], isLoading } = useQuery<MiniAppDTO[]>({
    queryKey: ['miniapps'],
    queryFn: () => apiFetch<MiniAppDTO[]>('/api/miniapps'),
    staleTime: 30_000,
  });

  const handleLaunch = async (appId: string) => {
    try {
      const launch = await apiFetch<MiniAppLaunchDTO>(
        `/api/miniapps/${encodeURIComponent(appId)}/launch`,
        { method: 'POST', body: JSON.stringify({ theme: 'light' }) },
      );
      setActiveLaunch(launch);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not launch app');
    }
  };

  const shownApps =
    tab === 'installed'
      ? miniApps.filter((a) => a.launchesCount > 0 || a.isBuiltIn)
      : tab === 'tools'
        ? miniApps.filter((a) => !a.isBuiltIn || a.name.toLowerCase().includes('timer'))
        : miniApps;

  return (
    <div className="flex flex-col gap-3 px-3 py-3">
      <div className="flex items-center gap-1.5">
        {([
          ['for_you', 'For You'],
          ['installed', 'Installed'],
          ['tools', 'Tools'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors',
              tab === id
                ? 'bg-[#075E54] text-white dark:bg-[#179c67] dark:text-[#041913]'
                : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Dark emerald hero card mirroring the allgood? Apps mockup */}
      <div className="relay-splash-bg overflow-hidden rounded-2xl p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium text-[#9BF6BA]">allgood? Apps</p>
            <h2 className="mt-0.5 text-base font-bold leading-snug">Do more inside allgood?</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#d3f6e0]">
              Discover useful tools, bots, business catalogs, and sandboxed mini apps.
            </p>
          </div>
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#25D366]/25 text-[#9BF6BA]">
            <Sparkles className="size-5" aria-hidden="true" />
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-8 text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
        </div>
      ) : (
        <ul className="space-y-2">
          {shownApps.map((app) => (
            <li
              key={app.id}
              className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3 transition-colors hover:bg-accent/40"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                <AppWindow className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{app.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {app.description || app.url}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleLaunch(app.id)}
                className="h-8 rounded-full border-primary/25 px-3.5 text-xs font-semibold text-primary hover:bg-accent"
              >
                Open
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-1 space-y-2 border-t border-border/70 pt-3">
        <button
          type="button"
          onClick={() => setNearbyOpen(true)}
          className="flex w-full items-center gap-3 rounded-2xl border border-[#25D366]/35 bg-[#E8F5EC]/65 p-3 text-left transition-colors hover:bg-[#E8F5EC] dark:bg-[#14332a]/65 dark:hover:bg-[#14332a]"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#075E54] text-white dark:bg-[#25D366] dark:text-[#04241a]">
            <Radio className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Nearby Drop (Offline)</p>
            <p className="text-xs text-muted-foreground">Sound-Wave, Hotspot P2P &amp; NFC Tag</p>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenStudio}
          className="flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-card p-3 text-left transition-colors hover:bg-accent/50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Bot className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Bots &amp; Mini App Studio</p>
            <p className="text-xs text-muted-foreground">Create bots, webhooks &amp; register apps</p>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenStudio}
          className="flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-card p-3 text-left transition-colors hover:bg-accent/50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Briefcase className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Business &amp; Catalog</p>
            <p className="text-xs text-muted-foreground">Storefront items, greetings &amp; appointments</p>
          </div>
        </button>
      </div>

      <MiniAppRunnerModal launch={activeLaunch} onClose={() => setActiveLaunch(null)} />
      <NearbyDropDialog open={nearbyOpen} onOpenChange={setNearbyOpen} />
    </div>
  );
}
