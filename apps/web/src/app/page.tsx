import Link from 'next/link';
import {
  Bookmark,
  CheckCheck,
  Download,
  FileArchive,
  Github,
  Layers,
  Link2,
  MessageCircle,
  Mic,
  Paperclip,
  Phone,
  Search,
  SendHorizontal,
  Settings,
  Smile,
  SquarePen,
  Users,
  Video,
  Zap,
  LayoutGrid,
  Radio,
} from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { HeroDemoActions } from '@/features/demo/HeroDemoActions';

const pillars = [
  {
    icon: Link2,
    title: 'Connect',
    description: 'People, phone contacts, teams, and communities — one click away.',
  },
  {
    icon: Zap,
    title: 'Sync',
    description: 'Stay in real time across desktop, tablet, mobile, and offline queues.',
  },
  {
    icon: Layers,
    title: 'Build',
    description: 'Bots, mini apps, channels, E2EE secret chats, and live calls together.',
  },
] as const;

const swatches = [
  { name: 'Primary', hex: '#075E54', dark: true },
  { name: 'Accent', hex: '#25D366', dark: false },
  { name: 'Surface', hex: '#E8F5EC', dark: false },
  { name: 'Background', hex: '#FAFFFB', dark: false },
] as const;

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      {/* Splash-style atmospheric hero */}
      <div className="relay-splash-bg relative overflow-hidden text-white">
        <header className="relative z-10 w-full border-b border-white/10">
          <nav
            aria-label="Primary"
            className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))]"
          >
            <Link
              href="/"
              className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <BrandMark size="sm" variant="inverted" />
            </Link>

            <div className="flex items-center gap-1 sm:gap-2">
              <div className="[&_button]:text-white/90 [&_button]:hover:bg-white/10 [&_button]:hover:text-white">
                <ThemeToggle />
              </div>
              <Link
                href="/login"
                className="inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Sign in
              </Link>
              <a
                href="https://github.com/themechanicx/relay"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <Github className="size-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">GitHub</span>
              </a>
            </div>
          </nav>
        </header>

        <section className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center px-5 pt-12 pb-16 text-center sm:pt-16 sm:pb-20">
          <BrandMark
            size="xl"
            variant="inverted"
            orientation="stack"
            showTagline
            className="mb-5"
          />
          <h1 className="max-w-2xl text-balance text-2xl font-semibold tracking-tight text-white sm:text-4xl">
            Connect · Sync · Build Together
          </h1>
          <p className="mt-3 max-w-xl text-balance text-sm leading-relaxed text-[#d3f6e0] sm:text-base">
            Message by phone number, share files, run communities, launch mini apps, and call in HD
            — all in one calm, encrypted workspace.
          </p>

          <HeroDemoActions />

          {/* Orbital glowing arc nodes echoing the Relay splash screen */}
          <div
            aria-hidden="true"
            className="pointer-events-none relative mt-10 h-6 w-full max-w-xl"
          >
            <svg viewBox="0 0 600 40" className="h-full w-full" fill="none">
              <path
                d="M20 36C180 2 420 2 580 36"
                stroke="#25D366"
                strokeOpacity="0.45"
                strokeWidth="1.5"
              />
              <circle cx="170" cy="14" r="3" fill="#25D366" />
              <circle cx="300" cy="8" r="4" fill="#9BF6BA" />
              <circle cx="430" cy="14" r="3" fill="#25D366" />
            </svg>
          </div>
        </section>
      </div>

      {/* 3-Column Desktop App Showcase mirroring the Relay reference mockup */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] -mt-8 pb-16 sm:pb-20">
        <section
          aria-hidden="true"
          className="relative z-20 w-full max-w-4xl overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
        >
          {/* Window chrome */}
          <div className="flex h-8 items-center gap-1.5 border-b border-border/70 bg-muted/60 px-3.5">
            <span className="size-2.5 rounded-full bg-[#FF5F57]" />
            <span className="size-2.5 rounded-full bg-[#FEBC2E]" />
            <span className="size-2.5 rounded-full bg-[#28C840]" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[176px_260px_1fr]">
            {/* Left Navigation Rail */}
            <div className="hidden flex-col justify-between border-r border-border bg-card p-3 md:flex">
              <div className="flex flex-col gap-1">
                <BrandMark size="sm" className="px-2 pb-3 pt-1" />
                {[
                  { icon: MessageCircle, label: 'Chats', badge: '12', active: true },
                  { icon: Phone, label: 'Calls' },
                  { icon: Users, label: 'Communities' },
                  { icon: Radio, label: 'Channels' },
                  { icon: LayoutGrid, label: 'Apps' },
                ].map(({ icon: Icon, label, badge, active }) => (
                  <div
                    key={label}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium ${
                      active
                        ? 'bg-accent text-primary font-semibold'
                        : 'text-muted-foreground'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Icon className="size-3.5" />
                      {label}
                    </span>
                    {badge ? (
                      <span className="rounded-full bg-[#25D366] px-1.5 py-0.5 text-[10px] font-bold text-[#05362e]">
                        {badge}
                      </span>
                    ) : null}
                  </div>
                ))}
                <div className="my-2 border-t border-border/70" />
                <div className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground">
                  <Bookmark className="size-3.5" />
                  Saved
                </div>
                <div className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground">
                  <Settings className="size-3.5" />
                  Settings
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-border/60 pt-3 px-1">
                <div className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                  A
                  <span className="absolute right-0 bottom-0 size-2 rounded-full bg-[#25D366] ring-2 ring-card" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[11px] font-semibold text-foreground">Aarav Sharma</div>
                  <div className="truncate text-[10px] text-muted-foreground">@aarav</div>
                </div>
              </div>
            </div>

            {/* Middle Chat List */}
            <div className="hidden flex-col border-r border-border bg-card md:flex">
              <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
                <span className="text-sm font-bold text-foreground">Chats</span>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Search className="size-3.5" />
                  <SquarePen className="size-3.5" />
                </div>
              </div>
              <div className="flex gap-1.5 px-3 pb-2.5 text-[10px] font-semibold">
                <span className="rounded-full bg-[#075E54] px-2.5 py-0.5 text-white">All</span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">Unread 3</span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">Groups</span>
              </div>
              <div className="flex flex-col gap-0.5 px-2 pb-3">
                {[
                  { name: 'Team Relay', sub: 'Build v2.1 is ready.', time: '2:14 PM', badge: '2', initials: 'TR' },
                  { name: 'Product Design', sub: 'Offline sync working.', time: '11:30 AM', active: true, initials: 'PD' },
                  { name: 'Family ❤️', sub: 'Dinner at 8?', time: '12:47 PM', badge: '1', initials: 'FM' },
                  { name: 'Priya Verma', sub: 'See you tomorrow!', time: '10:02 AM', initials: 'PV' },
                ].map((c) => (
                  <div
                    key={c.name}
                    className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 ${
                      c.active ? 'bg-accent ring-1 ring-primary/15' : ''
                    }`}
                  >
                    <div
                      className={`flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        c.active ? 'bg-[#075E54] text-white' : 'bg-primary/12 text-primary'
                      }`}
                    >
                      {c.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold text-foreground">{c.name}</span>
                        <span className="text-[9px] text-muted-foreground">{c.time}</span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[10px] text-muted-foreground">{c.sub}</span>
                        {c.badge ? (
                          <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-[9px] font-bold text-[#05362e]">
                            {c.badge}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Conversation Canvas */}
            <div className="flex flex-col relay-chat-wallpaper">
              <div className="flex h-12 items-center justify-between border-b border-border bg-card px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#075E54] text-[11px] font-bold text-white">
                    PD
                  </div>
                  <div className="leading-tight">
                    <div className="text-xs font-semibold text-foreground">Product Design</div>
                    <div className="text-[10px] text-muted-foreground">12 members · Development</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-muted-foreground">
                  <Video className="size-4" />
                  <Phone className="size-4" />
                  <Search className="size-3.5" />
                </div>
              </div>

              <div className="flex flex-col gap-2 px-4 py-4">
                <span className="self-center rounded-full bg-card/90 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground shadow-2xs">
                  Today
                </span>

                <div className="max-w-[82%] self-start rounded-2xl rounded-tl-sm border border-bubble-in-border bg-bubble-in px-3 py-2 text-xs text-bubble-in-foreground shadow-2xs">
                  <div className="font-semibold text-[#075E54] dark:text-[#25D366] text-[10px]">
                    Ayan Dev
                  </div>
                  <p className="mt-0.5">The messaging backend is now stable.</p>
                  <div className="mt-0.5 text-right text-[9px] tabular-nums text-muted-foreground">
                    1:20 PM
                  </div>
                </div>

                <div className="flex max-w-[82%] items-center gap-2.5 self-start rounded-2xl border border-bubble-in-border bg-bubble-in px-3 py-2 shadow-2xs">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#25D366] text-[9px] font-bold text-white">
                    ZIP
                  </span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-[11px] font-semibold text-foreground">
                      messaging-v2.1.zip
                    </div>
                    <div className="text-[9px] text-muted-foreground">42.6 MB · ZIP</div>
                  </div>
                  <Download className="size-3.5 text-muted-foreground" />
                </div>

                <div className="max-w-[82%] self-end rounded-2xl rounded-tr-sm bg-bubble-out px-3 py-2 text-xs text-bubble-out-foreground shadow-2xs">
                  <p>Great! Push the final build and update the changelog.</p>
                  <div className="mt-0.5 flex items-center justify-end gap-1 text-[9px] tabular-nums text-bubble-out-foreground/75">
                    <span>1:32 PM</span>
                    <CheckCheck className="size-3 text-tick-read" />
                  </div>
                </div>

                <div className="flex flex-col items-start gap-1 self-start">
                  <div className="rounded-2xl rounded-tl-sm border border-bubble-in-border bg-bubble-in px-3 py-2 text-xs text-bubble-in-foreground shadow-2xs">
                    <div className="font-semibold text-[#075E54] dark:text-[#25D366] text-[10px]">
                      Rafiq Ahmed
                    </div>
                    <p className="mt-0.5">Offline queue working properly. Messages sync on reconnect.</p>
                  </div>
                  <div className="flex gap-1 pl-2">
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] shadow-2xs">
                      👍 3
                    </span>
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] shadow-2xs">
                      🚀 1
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-border/60 bg-card/85 px-3 py-2.5">
                <div className="flex h-8 flex-1 items-center gap-2 rounded-full border border-border bg-background px-3 text-[11px] text-muted-foreground">
                  <Smile className="size-3.5" />
                  <span className="flex-1">Type a message…</span>
                  <Paperclip className="size-3.5" />
                  <Mic className="size-3.5" />
                </div>
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#075E54] text-white">
                  <SendHorizontal className="size-3.5" />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Connect · Sync · Build Pillars */}
        <section aria-labelledby="pillars-heading" className="mt-14 w-full max-w-4xl">
          <h2 id="pillars-heading" className="sr-only">
            Why Relay
          </h2>
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            {pillars.map(({ icon: Icon, title, description }) => (
              <li
                key={title}
                className="flex flex-col items-center gap-2 rounded-2xl border border-border/80 bg-card p-6 text-center shadow-2xs"
              >
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-accent text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="text-base font-bold text-foreground">{title}</h3>
                <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* Brand Palette Strip */}
        <section
          aria-labelledby="palette-heading"
          className="mt-10 flex w-full max-w-4xl flex-col items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card px-6 py-5 sm:flex-row"
        >
          <div className="text-center sm:text-left">
            <h2 id="palette-heading" className="text-sm font-bold text-foreground">
              Logo &amp; Brand Identity
            </h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
              A globe for a connected world, a paper plane for real-time messaging, and an orbital
              path symbolizing a seamless relay across devices and communities.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {swatches.map((s) => (
              <div key={s.hex} className="flex flex-col items-center gap-1">
                <span
                  className="size-9 rounded-xl border border-border shadow-2xs"
                  style={{ backgroundColor: s.hex }}
                  title={`${s.name} ${s.hex}`}
                />
                <span className="text-[10px] font-medium text-muted-foreground">{s.name}</span>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border/70 py-6 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 text-center text-xs text-muted-foreground sm:flex-row sm:text-left">
          <p className="flex items-center gap-1.5">
            <FileArchive className="size-3.5 text-primary" aria-hidden="true" />
            Relay® · The Communication Network
          </p>
          <nav aria-label="Footer links" className="flex items-center gap-4">
            <Link href="/status" className="hover:text-foreground hover:underline">
              Status
            </Link>
            <Link href="/privacy" className="hover:text-foreground hover:underline">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground hover:underline">
              Terms
            </Link>
          </nav>
          <p>Next.js · Express · Socket.IO · MongoDB · Redis · WebRTC</p>
        </div>
      </footer>
    </div>
  );
}
