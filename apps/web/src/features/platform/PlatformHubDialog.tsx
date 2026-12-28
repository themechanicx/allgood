'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type {
  BotDTO,
  BusinessProfileDTO,
  CatalogItemDTO,
  ConversationDTO,
  MiniAppDTO,
  MiniAppLaunchDTO,
} from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  AppWindow,
  Bot,
  Briefcase,
  Copy,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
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
import { MiniAppRunnerModal } from './MiniAppRunnerModal';

type HubTab = 'bots' | 'apps' | 'business';

export function PlatformHubDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<HubTab>('bots');
  const [loading, setLoading] = useState(false);

  // Bots state
  const [myBots, setMyBots] = useState<BotDTO[]>([]);
  const [marketplace, setMarketplace] = useState<BotDTO[]>([]);
  const [botName, setBotName] = useState('');
  const [botUsername, setBotUsername] = useState('');
  const [botWebhook, setBotWebhook] = useState('');
  const [newToken, setNewToken] = useState<string | null>(null);

  // Mini Apps state
  const [miniApps, setMiniApps] = useState<MiniAppDTO[]>([]);
  const [appName, setAppName] = useState('');
  const [appUrl, setAppUrl] = useState('');
  const [activeLaunch, setActiveLaunch] = useState<MiniAppLaunchDTO | null>(null);

  // Business state
  const [biz, setBiz] = useState<BusinessProfileDTO | null>(null);
  const [itemTitle, setItemTitle] = useState('');
  const [itemPrice, setItemPrice] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    if (tab === 'bots') {
      Promise.all([
        apiFetch<BotDTO[]>('/api/bots'),
        apiFetch<BotDTO[]>('/api/bots/marketplace'),
      ])
        .then(([mine, pub]) => {
          setMyBots(mine);
          setMarketplace(pub);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    } else if (tab === 'apps') {
      apiFetch<MiniAppDTO[]>('/api/miniapps')
        .then(setMiniApps)
        .catch(() => undefined)
        .finally(() => setLoading(false));
    } else {
      apiFetch<BusinessProfileDTO>('/api/business/me')
        .then(setBiz)
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }
  }, [open, tab]);

  const handleCreateBot = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ bot: BotDTO; token: string }>('/api/bots', {
        method: 'POST',
        body: JSON.stringify({
          name: botName.trim(),
          username: botUsername.trim().toLowerCase().replace(/^@/, ''),
          description: 'Developer bot',
          webhookUrl: botWebhook.trim() || null,
          commands: [{ command: 'start', description: 'Start bot' }],
        }),
      });
      setMyBots((prev) => [res.bot, ...prev]);
      setNewToken(res.token);
      setBotName('');
      setBotUsername('');
      setBotWebhook('');
      toast.success('Bot created — copy token now (shown once!)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create bot');
    }
  };

  const handleStartBotChat = async (botId: string) => {
    try {
      const conv = await apiFetch<ConversationDTO>(`/api/bots/${encodeURIComponent(botId)}/start`, {
        method: 'POST',
      });
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      onOpenChange(false);
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start bot chat');
    }
  };

  const handleLaunchApp = async (appId: string) => {
    try {
      const launch = await apiFetch<MiniAppLaunchDTO>(
        `/api/miniapps/${encodeURIComponent(appId)}/launch`,
        { method: 'POST', body: JSON.stringify({ theme: 'dark' }) },
      );
      setActiveLaunch(launch);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not launch app');
    }
  };

  const handleRegisterApp = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<MiniAppDTO>('/api/miniapps', {
        method: 'POST',
        body: JSON.stringify({ name: appName.trim(), url: appUrl.trim(), permissions: ['theme'] }),
      });
      setMiniApps((prev) => [...prev, created]);
      setAppName('');
      setAppUrl('');
      toast.success('Mini App registered');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not register Mini App');
    }
  };

  const handleSaveBiz = async (patch: Partial<BusinessProfileDTO>) => {
    try {
      const updated = await apiFetch<BusinessProfileDTO>('/api/business/me', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setBiz(updated);
      toast.success('Business profile saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleAddCatalogItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!itemTitle.trim() || !biz) return;
    try {
      const item = await apiFetch<CatalogItemDTO>('/api/business/me/catalog', {
        method: 'POST',
        body: JSON.stringify({
          title: itemTitle.trim(),
          price: Math.max(0, Number(itemPrice) || 0),
          currency: 'INR',
          inStock: true,
        }),
      });
      setBiz({ ...biz, catalog: [...biz.catalog, item] });
      setItemTitle('');
      setItemPrice('');
      toast.success('Product added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add product');
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Apps, Bots &amp; Business</DialogTitle>
            <DialogDescription>
              Build bots, launch sandboxed Mini Apps, and configure your business catalog.
            </DialogDescription>
          </DialogHeader>

          <div role="tablist" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
            {([
              ['bots', 'Bots', Bot],
              ['apps', 'Mini Apps', AppWindow],
              ['business', 'Business', Briefcase],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                  tab === id
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="relay-scroll max-h-[60dvh] space-y-4 overflow-y-auto pr-1">
            {loading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            ) : null}

            {!loading && tab === 'bots' ? (
              <div className="space-y-4">
                <form onSubmit={(e) => void handleCreateBot(e)} className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                  <p className="text-xs font-semibold">Create developer bot</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Input value={botName} onChange={(e) => setBotName(e.target.value)} placeholder="Display name" required className="h-8 text-xs" />
                    <Input value={botUsername} onChange={(e) => setBotUsername(e.target.value)} placeholder="bot_handle" required className="h-8 text-xs" />
                  </div>
                  <Input value={botWebhook} onChange={(e) => setBotWebhook(e.target.value)} placeholder="Webhook https://... (optional)" className="h-8 text-xs" />
                  <Button type="submit" size="sm" className="w-full">
                    <Plus className="size-3.5" /> Create bot
                  </Button>
                </form>

                {newToken ? (
                  <div className="space-y-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                    <p className="font-semibold text-amber-800 dark:text-amber-200">
                      Copy your bot token now (shown once — stored hashed on server):
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate rounded bg-background px-2 py-1 font-mono">{newToken}</code>
                      <Button
                        size="icon"
                        variant="outline"
                        className="size-7"
                        onClick={() => {
                          void navigator.clipboard?.writeText(newToken);
                          toast.success('Copied');
                        }}
                      >
                        <Copy className="size-3" />
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground">Marketplace &amp; your bots</p>
                  {(myBots.length === 0 && marketplace.length === 0) ? (
                    <p className="text-xs text-muted-foreground">No bots created yet.</p>
                  ) : (
                    <ul className="divide-y divide-border rounded-xl border border-border">
                      {Array.from(new Map([...myBots, ...marketplace].map((b) => [b.id, b])).values()).map((b) => (
                        <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{b.name}</p>
                            <p className="truncate text-muted-foreground">@{b.username}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void handleStartBotChat(b.id)}>
                              Chat
                            </Button>
                            {myBots.some((mb) => mb.id === b.id) ? (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-7 text-danger"
                                onClick={() => {
                                  void apiFetch(`/api/bots/${encodeURIComponent(b.id)}`, { method: 'DELETE' }).then(() =>
                                    setMyBots((prev) => prev.filter((x) => x.id !== b.id)),
                                  );
                                }}
                                aria-label={`Delete ${b.name}`}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {!loading && tab === 'apps' ? (
              <div className="space-y-4">
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {miniApps.map((app) => (
                    <li key={app.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{app.name}</p>
                        <p className="truncate text-muted-foreground">{app.description || app.url}</p>
                      </div>
                      <Button size="sm" className="h-7 text-xs" onClick={() => void handleLaunchApp(app.id)}>
                        <Play className="size-3" /> Launch
                      </Button>
                    </li>
                  ))}
                </ul>

                <form onSubmit={(e) => void handleRegisterApp(e)} className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                  <p className="text-xs font-semibold">Register Mini App</p>
                  <Input value={appName} onChange={(e) => setAppName(e.target.value)} placeholder="App name" required className="h-8 text-xs" />
                  <Input value={appUrl} onChange={(e) => setAppUrl(e.target.value)} placeholder="https://... or /mini-apps/..." required className="h-8 text-xs" />
                  <Button type="submit" size="sm" variant="outline" className="w-full">
                    Register
                  </Button>
                </form>
              </div>
            ) : null}

            {!loading && tab === 'business' && biz ? (
              <div className="space-y-4 text-xs">
                <label className="flex items-center justify-between rounded-xl border border-border bg-muted/30 p-3">
                  <div>
                    <p className="font-semibold">Business mode</p>
                    <p className="text-muted-foreground">Expose storefront catalog &amp; appointments.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={biz.enabled}
                    onChange={(e) => void handleSaveBiz({ enabled: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={biz.businessName}
                    onChange={(e) => setBiz({ ...biz, businessName: e.target.value })}
                    placeholder="Business name"
                    className="h-8 text-xs"
                  />
                  <Input
                    value={biz.category}
                    onChange={(e) => setBiz({ ...biz, category: e.target.value })}
                    placeholder="Category"
                    className="h-8 text-xs"
                  />
                </div>
                <Input
                  value={biz.greetingMessage}
                  onChange={(e) => setBiz({ ...biz, greetingMessage: e.target.value })}
                  placeholder="Greeting auto-reply message"
                  className="h-8 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void handleSaveBiz({
                      businessName: biz.businessName,
                      category: biz.category,
                      greetingMessage: biz.greetingMessage,
                    })
                  }
                >
                  Save business profile
                </Button>

                <div className="space-y-2 border-t border-border pt-3">
                  <p className="font-semibold">Product catalog ({biz.catalog.length})</p>
                  <form onSubmit={(e) => void handleAddCatalogItem(e)} className="flex gap-2">
                    <Input value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} placeholder="Item name" required className="h-8 text-xs" />
                    <Input value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} type="number" min="0" placeholder="₹" required className="h-8 w-24 text-xs" />
                    <Button type="submit" size="sm" className="h-8">
                      Add
                    </Button>
                  </form>
                  {biz.catalog.length > 0 ? (
                    <ul className="divide-y divide-border rounded-lg border border-border">
                      {biz.catalog.map((item) => (
                        <li key={item.id} className="flex items-center justify-between px-3 py-2">
                          <span className="truncate font-medium">{item.title}</span>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-muted-foreground">
                              {item.currency} {item.price}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void apiFetch(`/api/business/me/catalog/${encodeURIComponent(item.id)}`, {
                                  method: 'DELETE',
                                }).then(() =>
                                  setBiz({ ...biz, catalog: biz.catalog.filter((i) => i.id !== item.id) }),
                                );
                              }}
                              className="text-danger"
                              aria-label={`Remove ${item.title}`}
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="text-[11px] text-muted-foreground">
                    Note: Order inquiries send a cart summary into chat. Real online UPI/card
                    checkout requires merchant KYC &amp; payment gateway keys.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <MiniAppRunnerModal launch={activeLaunch} onClose={() => setActiveLaunch(null)} />
    </>
  );
}
