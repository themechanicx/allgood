import Link from 'next/link';
import {
  Bookmark,
  CheckCheck,
  Download,
  Github,
  Languages,
  LayoutGrid,
  Lock,
  MessageCircle,
  Mic,
  Monitor,
  Paperclip,
  Phone,
  Radio,
  Search,
  SendHorizontal,
  Settings,
  ShieldCheck,
  Smartphone,
  Smile,
  SquarePen,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { HeroDemoActions } from '@/features/demo/HeroDemoActions';
import { DownloadSection } from '@/features/download/DownloadSection';
import { DOWNLOAD_LINKS } from '@/lib/downloads';

const capabilities = [
  {
    icon: Zap,
    title: 'Synced Everywhere',
    description:
      'Sign in once with email or phone number. Every message, call log, and contact stays aligned across PC and mobile.',
  },
  {
    icon: Video,
    title: 'HD Voice & Video Calls',
    description:
      'Native screen sharing on desktop, lock-screen ringing on Android, and system tray call popups with ringtones.',
  },
  {
    icon: Languages,
    title: 'allgood? Live Dub',
    description:
      'Real-time translated captions and voice dubbing across languages so conversations flow without barriers.',
  },
  {
    icon: Lock,
    title: 'Zero-Leak Vault',
    description:
      'Share sensitive IDs and files with spotlight peek, dynamic watermarks, expiry timers, and instant remote revoke.',
  },
  {
    icon: ShieldCheck,
    title: 'Family Scam Shield',
    description:
      'Flags phishing phrases and suspicious links during unknown calls and alerts your trusted guardian.',
  },
  {
    icon: Users,
    title: 'Communities & E2EE',
    description:
      'Organize topic communities, broadcast channels, sandboxed mini apps, and end-to-end encrypted secret chats.',
  },
] as const;

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      {/* Sticky Minimal Header */}
      <header className="sticky top-0 z-40 h-16 w-full border-b border-border/70 bg-background/85 backdrop-blur-md">
        <nav
          aria-label="Primary"
          className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))]"
        >
          <Link
            href="/"
            className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <BrandMark size="sm" />
          </Link>

          <div className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <Link href="/download" prefetch={false} className="transition-colors hover:text-foreground">
              Download
            </Link>
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <Link href="/status" prefetch={false} className="transition-colors hover:text-foreground">
              Status
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            <Link
              href="/login"
              prefetch={false}
              className="inline-flex h-9 items-center rounded-full px-3.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Sign in
            </Link>
            <Link
              href="/download"
              prefetch={false}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Download className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Download</span>
            </Link>
          </div>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))]">
        {/* Editorial Minimal Hero */}
        <section className="flex w-full max-w-3xl flex-col items-center pt-16 pb-14 text-center sm:pt-24 sm:pb-16">
          <span className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 font-mono text-[11px] font-medium tracking-wide text-muted-foreground">
            allgood? · Encrypted Real-Time Messaging
          </span>

          <h1 className="mt-6 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]">
            Private messaging and calls, built for every device.
          </h1>

          <p className="mt-5 max-w-xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
            Chat by phone or email, answer calls across PC and mobile with one account, and keep
            sensitive files under your control.
          </p>

          {/* Direct Download Pill Strip */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <a
              href={DOWNLOAD_LINKS.windowsSetup}
              download="AllGood-Windows-Setup.exe"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Monitor className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Download for Windows</span>
            </a>
            <a
              href={DOWNLOAD_LINKS.androidApk}
              download="AllGood-Android.apk"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Download Android APK</span>
            </a>
            <Link
              href="/download"
              prefetch={false}
              className="inline-flex h-10 items-center rounded-full px-3 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              All platforms
            </Link>
          </div>

          <HeroDemoActions />
        </section>

        {/* Direct Download Hub */}
        <section
          id="download"
          aria-labelledby="download-heading"
          className="w-full max-w-5xl scroll-mt-24 border-t border-border/70 py-14 sm:py-16 [content-visibility:auto] [contain-intrinsic-size:auto_560px]"
        >
          <div className="mb-8 flex flex-col items-center text-center">
            <h2
              id="download-heading"
              className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
            >
              Download allgood?
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">
              One account across phone and desktop. Install directly — no app store gates.
            </p>
          </div>
          <DownloadSection />
        </section>

        {/* Refined 3-Column Product Preview */}
        <section
          aria-hidden="true"
          className="w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-card shadow-lg [content-visibility:auto] [contain-intrinsic-size:auto_520px]"
        >
          <div className="flex h-9 items-center justify-between border-b border-border/70 bg-muted/60 px-4">
            <div className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-border" />
              <span className="size-2.5 rounded-full bg-border" />
              <span className="size-2.5 rounded-full bg-border" />
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">allgood? Desktop</span>
            <span className="w-10" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[176px_260px_1fr]">
            {/* Left Navigation Rail */}
            <div className="hidden flex-col justify-between border-r border-border bg-card p-3 md:flex">
              <div className="flex flex-col gap-1">
                <BrandMark size="sm" className="px-2 pt-1 pb-3" />
                {[
                  { icon: MessageCircle, label: 'Chats', badge: '4', active: true },
                  { icon: Phone, label: 'Calls' },
                  { icon: Users, label: 'Communities' },
                  { icon: Radio, label: 'Channels' },
                  { icon: LayoutGrid, label: 'Apps' },
                ].map(({ icon: Icon, label, badge, active }) => (
                  <div
                    key={label}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium ${
                      active
                        ? 'bg-accent font-semibold text-foreground'
                        : 'text-muted-foreground'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Icon className="size-3.5" />
                      {label}
                    </span>
                    {badge ? (
                      <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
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

              <div className="flex items-center gap-2 border-t border-border/60 px-1 pt-3">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                  A
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[11px] font-semibold text-foreground">
                    Aarav Sharma
                  </div>
                  <div className="truncate text-[10px] text-muted-foreground">Online</div>
                </div>
              </div>
            </div>

            {/* Middle Chat List */}
            <div className="hidden flex-col border-r border-border bg-card md:flex">
              <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
                <span className="text-sm font-semibold text-foreground">Chats</span>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Search className="size-3.5" />
                  <SquarePen className="size-3.5" />
                </div>
              </div>
              <div className="flex gap-1.5 px-3 pb-2.5 text-[10px] font-medium">
                <span className="rounded-full bg-primary px-2.5 py-0.5 text-primary-foreground">
                  All
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                  Unread
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                  Groups
                </span>
              </div>
              <div className="flex flex-col gap-0.5 px-2 pb-3">
                {[
                  {
                    name: 'Team allgood?',
                    sub: 'Desktop build v1.0 is ready.',
                    time: '2:14 PM',
                    badge: '2',
                    initials: 'TR',
                  },
                  {
                    name: 'Product Design',
                    sub: 'Synced across PC and phone.',
                    time: '11:30 AM',
                    active: true,
                    initials: 'PD',
                  },
                  {
                    name: 'Family',
                    sub: 'Dinner at 8?',
                    time: '12:47 PM',
                    badge: '1',
                    initials: 'FM',
                  },
                  {
                    name: 'Priya Verma',
                    sub: 'See you tomorrow.',
                    time: '10:02 AM',
                    initials: 'PV',
                  },
                ].map((c) => (
                  <div
                    key={c.name}
                    className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 ${
                      c.active ? 'bg-accent ring-1 ring-border' : ''
                    }`}
                  >
                    <div
                      className={`flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                        c.active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-foreground'
                      }`}
                    >
                      {c.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold text-foreground">
                          {c.name}
                        </span>
                        <span className="text-[9px] text-muted-foreground">{c.time}</span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[10px] text-muted-foreground">{c.sub}</span>
                        {c.badge ? (
                          <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground">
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
            <div className="flex flex-col bg-muted/30">
              <div className="flex h-12 items-center justify-between border-b border-border bg-card px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                    PD
                  </div>
                  <div className="leading-tight">
                    <div className="text-xs font-semibold text-foreground">Product Design</div>
                    <div className="text-[10px] text-muted-foreground">12 members · Active</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-muted-foreground">
                  <Video className="size-4" />
                  <Phone className="size-4" />
                  <Search className="size-3.5" />
                </div>
              </div>

              <div className="flex flex-col gap-2.5 px-4 py-5">
                <span className="self-center rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  Today
                </span>

                <div className="max-w-[82%] self-start rounded-2xl rounded-tl-sm border border-bubble-in-border bg-bubble-in px-3.5 py-2 text-xs text-bubble-in-foreground">
                  <div className="text-[10px] font-semibold text-foreground">Ayan Dev</div>
                  <p className="mt-0.5">Desktop and mobile stay synced under one account.</p>
                  <div className="mt-0.5 text-right text-[9px] tabular-nums text-muted-foreground">
                    1:20 PM
                  </div>
                </div>

                <div className="flex max-w-[82%] items-center gap-2.5 self-start rounded-2xl border border-bubble-in-border bg-bubble-in px-3.5 py-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-[9px] font-semibold text-primary-foreground">
                    EXE
                  </span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-[11px] font-semibold text-foreground">
                      AllGood-Windows-Setup.exe
                    </div>
                    <div className="text-[9px] text-muted-foreground">
                      Windows x64 · Direct release
                    </div>
                  </div>
                  <Download className="size-3.5 text-muted-foreground" />
                </div>

                <div className="max-w-[82%] self-end rounded-2xl rounded-tr-sm bg-bubble-out px-3.5 py-2 text-xs text-bubble-out-foreground">
                  <p>Call answered on PC with zero lag. Looks clean.</p>
                  <div className="mt-0.5 flex items-center justify-end gap-1 text-[9px] tabular-nums text-bubble-out-foreground/75">
                    <span>1:32 PM</span>
                    <CheckCheck className="size-3 text-tick-read" />
                  </div>
                </div>

                <div className="max-w-[82%] self-start rounded-2xl rounded-tl-sm border border-bubble-in-border bg-bubble-in px-3.5 py-2 text-xs text-bubble-in-foreground">
                  <div className="text-[10px] font-semibold text-foreground">Rafiq Ahmed</div>
                  <p className="mt-0.5">
                    Offline queue and screen sharing are working across devices.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-border/70 bg-card px-3 py-2.5">
                <div className="flex h-8 flex-1 items-center gap-2 rounded-full border border-border bg-background px-3 text-[11px] text-muted-foreground">
                  <Smile className="size-3.5" />
                  <span className="flex-1">Message</span>
                  <Paperclip className="size-3.5" />
                  <Mic className="size-3.5" />
                </div>
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <SendHorizontal className="size-3.5" />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="w-full max-w-5xl scroll-mt-24 py-16 sm:py-20 [content-visibility:auto] [contain-intrinsic-size:auto_520px]"
        >
          <div className="mb-10 flex flex-col items-center text-center">
            <h2
              id="features-heading"
              className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
            >
              Built for calm, reliable communication
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">
              Everything you expect from a modern messenger, without the clutter or lock-in.
            </p>
          </div>

          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {capabilities.map(({ icon: Icon, title, description }) => (
              <li
                key={title}
                className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-6"
              >
                <span className="inline-flex size-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="text-base font-semibold tracking-tight text-foreground">{title}</h3>
                <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-border/70 py-7 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-center text-xs text-muted-foreground sm:flex-row sm:text-left">
          <p className="font-medium text-foreground">allgood? · The Communication Network</p>
          <nav aria-label="Footer links" className="flex flex-wrap items-center justify-center gap-5">
            <Link href="/download" prefetch={false} className="transition-colors hover:text-foreground">
              Download
            </Link>
            <Link href="/status" prefetch={false} className="transition-colors hover:text-foreground">
              Status
            </Link>
            <Link href="/privacy" prefetch={false} className="transition-colors hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" prefetch={false} className="transition-colors hover:text-foreground">
              Terms
            </Link>
            <a
              href="https://github.com/themechanicx/allgood"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
            >
              <Github className="size-3.5" aria-hidden="true" />
              <span>GitHub</span>
            </a>
          </nav>
          <p>Windows · macOS · Linux · Android · Web</p>
        </div>
      </footer>
    </div>
  );
}
