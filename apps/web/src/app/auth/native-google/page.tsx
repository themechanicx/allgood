'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { AuthProvidersDTO } from '@chat/shared';
import { Loader2 } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { ApiError, apiFetch } from '@/lib/api';

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

function loadGsiScript(): Promise<void> {
  if (typeof window !== 'undefined' && window.google?.accounts?.id) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Sign-In'));
    document.head.appendChild(script);
  });
}

function NativeGoogleSignInInner() {
  const searchParams = useSearchParams();
  const mode = searchParams?.get('mode') === 'merge' ? 'merge' : 'login';
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'handoff' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [deepLink, setDeepLink] = useState('');

  const startSignIn = useCallback(async () => {
    setStatus('loading');
    setErrorMsg('');
    try {
      const prov = await apiFetch<AuthProvidersDTO>('/api/auth/providers', { skipAuthRefresh: true });
      if (!prov.google.enabled || !prov.google.clientId) {
        throw new Error('Google Sign-In is not configured on the server yet.');
      }
      await loadGsiScript();
      const gsi = window.google?.accounts?.id as
        | {
            initialize: (opts: {
              client_id: string;
              ux_mode?: 'popup' | 'redirect';
              callback: (res: { credential?: string }) => void;
            }) => void;
            renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
            prompt?: () => void;
          }
        | undefined;
      if (!gsi || !hostRef.current) {
        throw new Error('Google Sign-In could not initialize.');
      }

      gsi.initialize({
        client_id: prov.google.clientId,
        ux_mode: 'popup',
        callback: (res) => {
          if (!res.credential) {
            setStatus('error');
            setErrorMsg('Google sign-in was cancelled.');
            return;
          }
          setStatus('handoff');
          void apiFetch<{ code: string }>('/api/auth/google-handoff', {
            method: 'POST',
            skipAuthRefresh: true,
            body: JSON.stringify({ idToken: res.credential }),
          })
            .then((handoff) => {
              const query = `code=${encodeURIComponent(handoff.code)}&mode=${encodeURIComponent(mode)}`;
              const link = `allgood://google-callback?${query}`;
              setDeepLink(link);
              window.location.href = link;
              // Legacy scheme fallback for older v1.1.0 installs if allgood:// wasn't registered.
              window.setTimeout(() => {
                window.location.href = `relay://google-callback?${query}`;
              }, 1200);
            })
            .catch((err) => {
              setStatus('error');
              setErrorMsg(
                err instanceof ApiError ? err.message : 'Could not complete Google handoff.',
              );
            });
        },
      });

      hostRef.current.innerHTML = '';
      gsi.renderButton(hostRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: 300,
      });
      setStatus('ready');
      // Automatically show Chrome's 1-tap device Google account selector when available.
      try {
        gsi.prompt?.();
      } catch {
        // User can tap the rendered button directly.
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Could not load Google Sign-In.');
    }
  }, [mode]);

  useEffect(() => {
    void startSignIn();
  }, [startSignIn]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-10 text-foreground">
      <div className="w-full max-w-sm space-y-5 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <div className="flex justify-center">
          <BrandMark size="md" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">
            {mode === 'merge' ? 'Choose Google account to merge' : 'Choose your Google account'}
          </h1>
          <p className="text-xs text-muted-foreground">
            Pick an account signed in on this device — no password typing needed.
          </p>
        </div>

        <div
          ref={hostRef}
          className={
            status === 'ready' ? 'flex min-h-11 w-full items-center justify-center' : 'hidden'
          }
        />

        {status === 'loading' ? (
          <div className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Loading Google accounts…</span>
          </div>
        ) : null}

        {status === 'handoff' ? (
          <div className="space-y-3 py-2">
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Returning to allgood?…</span>
            </div>
            {deepLink ? (
              <a
                href={deepLink}
                className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                Return to allgood?
              </a>
            ) : null}
          </div>
        ) : null}

        {status === 'error' ? (
          <div className="space-y-3">
            <p className="rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger">
              {errorMsg}
            </p>
            <button
              type="button"
              onClick={() => void startSignIn()}
              className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Try again
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
}

export default function NativeGoogleSignInPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
          Loading Google Sign-In…
        </main>
      }
    >
      <NativeGoogleSignInInner />
    </Suspense>
  );
}
