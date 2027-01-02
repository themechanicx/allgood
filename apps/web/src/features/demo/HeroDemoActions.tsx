'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

const CreateRoomDialog = dynamic(
  () => import('@/features/rooms/CreateRoomDialog').then((m) => m.CreateRoomDialog),
  { ssr: false },
);

export function HeroDemoActions() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roomOpen, setRoomOpen] = useState(false);

  const handleStartDemo = async () => {
    if (starting) return;
    setError(null);
    setStarting(true);

    try {
      const [{ startFreshDemo }, { resetClientSessionState }] = await Promise.all([
        import('./demoApi'),
        import('@/lib/resetSession'),
      ]);
      await startFreshDemo();
      resetClientSessionState(queryClient);
      router.push('/chat');
    } catch (err) {
      const { getDemoErrorMessage } = await import('./demoApi');
      setError(getDemoErrorMessage(err));
      setStarting(false);
    }
  };

  return (
    <div className="mt-8 flex w-full max-w-lg flex-col items-center">
      <div className="flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
        <Button
          type="button"
          size="lg"
          disabled={starting}
          onClick={() => void handleStartDemo()}
          className="min-h-11 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-xs transition hover:bg-primary/90"
        >
          {starting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Creating demo…</span>
            </>
          ) : (
            <>
              <span>Try Interactive Demo</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </>
          )}
        </Button>

        <Button
          asChild
          variant="outline"
          size="lg"
          className="min-h-11 rounded-full border-border bg-card px-6 text-sm font-medium text-foreground hover:bg-accent hover:text-foreground"
        >
          <Link href="/signup" prefetch={false}>
            Get Started
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
        <button
          type="button"
          onClick={() => setRoomOpen(true)}
          className="inline-flex items-center gap-1.5 font-medium text-foreground underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          Create Instant Room
        </button>
        <span aria-hidden="true" className="text-border">
          ·
        </span>
        <span>
          Have an account?{' '}
          <Link
            href="/login"
            prefetch={false}
            className="font-semibold text-foreground underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Sign in
          </Link>
        </span>
      </p>

      {roomOpen ? <CreateRoomDialog open={roomOpen} onOpenChange={setRoomOpen} /> : null}

      {error ? (
        <div
          role="alert"
          className="mt-4 flex w-full items-start gap-2 rounded-xl border border-danger-border bg-danger-bg px-3.5 py-2.5 text-left text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
