'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Link2Off, Loader2 } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import {
  getDemoErrorMessage,
  joinDemo,
  startFreshDemo,
  type JoinDemoResponse,
} from '@/features/demo/demoApi';

type JoinState =
  | { kind: 'joining' }
  | { kind: 'invalid' }
  | { kind: 'expired' }
  | { kind: 'error'; message: string };

const MAX_CACHED_JOIN_REQUESTS = 50;
// Deduplicate single-use token consumption across React StrictMode remounts.
const joinRequests = new Map<string, Promise<JoinDemoResponse>>();

function isExpiredDemoError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 410 || err.code === 'DEMO_LINK_EXPIRED');
}

function getOrStartJoin(token: string, isSameBrowserTab: boolean): Promise<JoinDemoResponse> {
  const existing = joinRequests.get(token);
  if (existing) {
    return existing;
  }
  if (joinRequests.size >= MAX_CACHED_JOIN_REQUESTS) {
    const oldestKey = joinRequests.keys().next().value;
    if (oldestKey !== undefined) {
      joinRequests.delete(oldestKey);
    }
  }
  const promise = joinDemo(token, isSameBrowserTab).catch((err: unknown) => {
    if (!isExpiredDemoError(err)) {
      joinRequests.delete(token);
    }
    throw err;
  });
  joinRequests.set(token, promise);
  return promise;
}

function JoinDemoFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-foreground"
    >
      <BrandMark size="lg" />
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        <span>Joining demo session…</span>
      </div>
    </div>
  );
}

function JoinDemoContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const token = searchParams.get('t')?.trim() ?? '';
  const tabParam = searchParams.get('tab');

  const [joinState, setJoinState] = useState<JoinState>(() =>
    token ? { kind: 'joining' } : { kind: 'invalid' },
  );
  const [startingFresh, setStartingFresh] = useState(false);
  const [freshError, setFreshError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setJoinState({ kind: 'invalid' });
      return;
    }

    setJoinState({ kind: 'joining' });
    const isSameBrowserTab =
      tabParam === '1' || (typeof window !== 'undefined' && window.opener !== null);

    let active = true;
    void getOrStartJoin(token, isSameBrowserTab)
      .then(() => {
        if (active) {
          resetClientSessionState(queryClient);
          router.replace('/chat');
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isExpiredDemoError(err)) {
          setJoinState({ kind: 'expired' });
        } else {
          setJoinState({ kind: 'error', message: getDemoErrorMessage(err) });
        }
      });

    return () => {
      active = false;
    };
  }, [token, tabParam, router, queryClient]);

  const handleStartFreshDemo = async () => {
    if (startingFresh) return;
    setFreshError(null);
    setStartingFresh(true);

    try {
      await startFreshDemo();
      resetClientSessionState(queryClient);
      router.replace('/chat');
    } catch (err) {
      setFreshError(getDemoErrorMessage(err));
      setStartingFresh(false);
    }
  };

  if (joinState.kind === 'joining') {
    return <JoinDemoFallback />;
  }

  const isInvalid = joinState.kind === 'invalid';
  const isExpired = joinState.kind === 'expired';
  const heading = isInvalid
    ? 'Invalid demo link'
    : isExpired
      ? 'This demo link was already used or expired'
      : 'Unable to join demo';
  const description = isInvalid
    ? 'This invite URL is missing a demo token. Start a new interactive demo to chat across two tabs.'
    : isExpired
      ? 'Demo friend links are single-use and expire after 24 hours. Start a fresh demo anytime.'
      : joinState.message;

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-5 flex items-center justify-between">
          <BrandMark size="sm" />
          <span
            className={
              joinState.kind === 'error'
                ? 'inline-flex size-9 items-center justify-center rounded-full bg-danger-bg text-danger'
                : 'inline-flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground'
            }
          >
            {joinState.kind === 'error' ? (
              <AlertCircle className="size-4" aria-hidden="true" />
            ) : (
              <Link2Off className="size-4" aria-hidden="true" />
            )}
          </span>
        </div>

        <h1 className="text-balance text-lg font-semibold tracking-tight text-foreground">
          {heading}
        </h1>
        <p className="mt-2 text-pretty text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>

        {freshError ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-sm text-danger"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{freshError}</span>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-3">
          <Button
            type="button"
            disabled={startingFresh}
            onClick={() => void handleStartFreshDemo()}
            className="min-h-11 w-full"
          >
            {startingFresh ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Starting demo…</span>
              </>
            ) : (
              <>
                <span>{isInvalid ? 'Try Interactive Demo' : 'Start a fresh demo'}</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </>
            )}
          </Button>

          <Link
            href="/login"
            className="inline-flex min-h-10 items-center justify-center rounded-lg text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function JoinDemoPage() {
  return (
    <Suspense fallback={<JoinDemoFallback />}>
      <JoinDemoContent />
    </Suspense>
  );
}
