import Link from 'next/link';
import { CheckCheck, Github, SendHorizontal, Smartphone, Users, Zap } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { HeroDemoActions } from '@/features/demo/HeroDemoActions';

const capabilities = [
  {
    icon: Zap,
    title: 'Instant sync',
    description: 'Messages, presence, and group updates stream live over WebSockets.',
  },
  {
    icon: CheckCheck,
    title: 'Live receipts',
    description: 'Track online status, typing indicators, and delivered or read ticks.',
  },
  {
    icon: Smartphone,
    title: 'Cross-device',
    description: 'Responsive two-pane workspace tuned for desktop, tablet, and mobile.',
  },
] as const;

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="w-full border-b border-border/60">
        <nav
          aria-label="Primary"
          className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))]"
        >
          <Link
            href="/"
            className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <BrandMark size="sm" />
          </Link>

          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Link
              href="/login"
              className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Sign in
            </Link>
            <a
              href="https://github.com/themechanicx/relay"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Github className="size-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">GitHub</span>
            </a>
          </div>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center pt-12 pb-16 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] sm:pt-16 sm:pb-20">
        <section className="flex max-w-2xl flex-col items-center text-center">
          <h1 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Real-time messaging, built for clarity.
          </h1>
          <p className="mt-4 max-w-xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
            Fast 1-to-1 and group chat with live presence, typing indicators, and read receipts —
            try it instantly in two tabs,{' '}
            <span className="whitespace-nowrap">no sign&#8209;up required.</span>
          </p>

          <HeroDemoActions />
        </section>

        <section
          aria-hidden="true"
          className="mt-12 w-full max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-sm sm:mt-14"
        >
          <div className="grid grid-cols-1 md:grid-cols-[240px_1fr]">
            <div className="hidden flex-col border-r border-border bg-card md:flex">
              <div className="flex h-13 items-center justify-between border-b border-border px-4">
                <span className="text-sm font-semibold text-foreground">Chats</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
                  2 active
                </span>
              </div>

              <div className="flex flex-col divide-y divide-border/50">
                <div className="flex items-center gap-3 bg-accent px-3.5 py-3">
                  <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                    DF
                    <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-accent-dot ring-2 ring-card" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        Demo Friend
                      </span>
                      <span className="text-[0.6875rem] text-muted-foreground">now</span>
                    </div>
                    <p className="truncate text-xs font-medium text-primary">typing…</p>
                  </div>
                </div>

                <div className="flex items-center gap-3 px-3.5 py-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Users className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        Demo Team
                      </span>
                      <span className="text-[0.6875rem] text-muted-foreground">2m</span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      Echo Bot: Ready when you are
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col bg-background">
              <div className="flex h-13 items-center justify-between border-b border-border bg-card px-4">
                <div className="flex items-center gap-2.5">
                  <div className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                    DF
                    <span className="absolute right-0 bottom-0 size-2 rounded-full bg-accent-dot ring-2 ring-card" />
                  </div>
                  <div className="leading-tight">
                    <div className="text-sm font-semibold text-foreground">Demo Friend</div>
                    <div className="text-[0.6875rem] font-medium text-primary">online</div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 px-4 py-4">
                <div className="max-w-[85%] self-start rounded-2xl rounded-tl-sm border border-bubble-in-border bg-bubble-in px-3.5 py-2 text-sm text-bubble-in-foreground shadow-2xs">
                  <p>Hey! Welcome to Relay — open my tab to chat live.</p>
                  <div className="mt-1 text-right text-[0.6875rem] tabular-nums text-muted-foreground">
                    10:41
                  </div>
                </div>

                <div className="max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-bubble-out px-3.5 py-2 text-sm text-bubble-out-foreground shadow-2xs">
                  <p>Clean interface. Read ticks and typing update instantly!</p>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[0.6875rem] tabular-nums text-bubble-out-foreground/85">
                    <span>10:42</span>
                    <CheckCheck className="size-3.5 text-tick-read" />
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start rounded-2xl rounded-tl-sm border border-bubble-in-border bg-bubble-in px-3.5 py-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-muted-foreground/70" />
                    <span className="size-1.5 rounded-full bg-muted-foreground/50" />
                    <span className="size-1.5 rounded-full bg-muted-foreground/30" />
                  </span>
                  <span>Demo Friend is typing…</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 border-t border-border bg-card px-4 py-2.5">
                <div className="flex h-9 flex-1 items-center rounded-full border border-border bg-background px-3.5 text-xs text-muted-foreground">
                  Message Demo Friend…
                </div>
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <SendHorizontal className="size-4" />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="capabilities-heading" className="mt-14 w-full max-w-4xl sm:mt-16">
          <h2 id="capabilities-heading" className="sr-only">
            Capabilities
          </h2>
          <ul className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            {capabilities.map(({ icon: Icon, title, description }) => (
              <li
                key={title}
                className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/70 p-5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <h3 className="text-sm font-semibold text-foreground">{title}</h3>
                </div>
                <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-border/70 py-6 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 text-center text-xs text-muted-foreground sm:flex-row sm:text-left">
          <p>Relay · Open-source portfolio project</p>
          <p>Next.js · Express · Socket.IO · MongoDB · Redis</p>
        </div>
      </footer>
    </div>
  );
}
