'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTypingStore } from '@/features/chat/useTypingStore';
import { disconnectSocket } from '@/lib/socket';
import { getDemoErrorMessage, startFreshDemo } from './demoApi';

export function HeroDemoActions() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartDemo = async () => {
    if (starting) return;
    setError(null);
    setStarting(true);

    try {
      await startFreshDemo();
      disconnectSocket();
      useTypingStore.getState().clearAll();
      queryClient.clear();
      router.push('/chat');
    } catch (err) {
      setError(getDemoErrorMessage(err));
      setStarting(false);
    }
  };

  return (
    <div className="mt-7 flex w-full max-w-md flex-col items-center">
      <div className="flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
        <Button
          type="button"
          size="lg"
          disabled={starting}
          onClick={() => void handleStartDemo()}
          className="min-h-12 px-6 text-base font-medium shadow-sm"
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

        <Button asChild variant="outline" size="lg" className="min-h-12 px-6 text-base">
          <Link href="/signup">Create Account</Link>
        </Button>
      </div>

      <p className="mt-4 text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Sign in
        </Link>
      </p>

      {error ? (
        <div
          role="alert"
          className="mt-4 flex w-full items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3.5 py-2.5 text-left text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
