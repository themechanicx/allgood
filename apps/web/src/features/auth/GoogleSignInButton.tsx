'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import type { AuthProvidersDTO, PublicUser } from '@chat/shared';
import { AlertCircle, Loader2 } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import { useAuth } from '@/stores/auth';

interface GoogleIdentityCredential {
  credential?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            ux_mode?: 'popup' | 'redirect';
            callback: (res: GoogleIdentityCredential) => void;
          }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export const COUNTRY_CODES = [
  { code: '+91', label: '🇮🇳 +91' },
  { code: '+1', label: '🇺🇸 +1' },
  { code: '+44', label: '🇬🇧 +44' },
  { code: '+971', label: '🇦🇪 +971' },
  { code: '+65', label: '🇸🇬 +65' },
  { code: '+61', label: '🇦🇺 +61' },
  { code: '+49', label: '🇩🇪 +49' },
  { code: '+880', label: '🇧🇩 +880' },
  { code: '+977', label: '🇳🇵 +977' },
] as const;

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
      const onLoad = () => resolve();
      const onErr = () => reject(new Error('Failed to load Google Sign-In'));
      existing.addEventListener('load', onLoad, { once: true });
      existing.addEventListener('error', onErr, { once: true });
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

export function GoogleSignInButton({
  onError,
  onCredential,
  buttonLabel = 'Continue with Google',
}: {
  onError: (msg: string) => void;
  onCredential?: (idToken: string) => Promise<void> | void;
  buttonLabel?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setSession = useAuth((s) => s.setSession);
  const { resolvedTheme } = useTheme();
  const [provider, setProvider] = useState<AuthProvidersDTO['google'] | null>(null);
  const [loading, setLoading] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [isNativeGoogle, setIsNativeGoogle] = useState(false);
  const buttonHostRef = useRef<HTMLDivElement>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  useEffect(() => {
    setIsNativeGoogle(
      typeof window !== 'undefined' && typeof window.RelayNative?.startGoogleSignIn === 'function',
    );
  }, []);

  const handleCredential = useCallback(
    (credential: string) => {
      setLoading(true);
      const customHandler = onCredentialRef.current;
      if (customHandler) {
        Promise.resolve(customHandler(credential))
          .catch((err) => {
            onErrorRef.current(
              err instanceof ApiError ? err.message : 'Google verification failed.',
            );
          })
          .finally(() => setLoading(false));
        return;
      }
      apiFetch<{ user: PublicUser; accessToken: string }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken: credential }),
      })
        .then((authRes) => {
          resetClientSessionState(queryClient);
          setSession({ user: authRes.user, accessToken: authRes.accessToken });
          router.replace('/chat');
        })
        .catch((err) => {
          onErrorRef.current(err instanceof ApiError ? err.message : 'Google sign-in failed.');
          setLoading(false);
        });
    },
    [queryClient, router, setSession],
  );

  // Consume single-use code returned from Android Chrome Custom Tabs 1-tap account picker.
  useEffect(() => {
    if (!isNativeGoogle || typeof window === 'undefined') return;
    let cancelled = false;
    const consumeCode = (code: string) => {
      if (!code || cancelled) return;
      setLoading(true);
      apiFetch<{ idToken: string }>('/api/auth/google-handoff/consume', {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify({ code }),
      })
        .then((res) => {
          if (!cancelled) handleCredential(res.idToken);
        })
        .catch((err) => {
          if (!cancelled) {
            setLoading(false);
            onErrorRef.current(
              err instanceof ApiError ? err.message : 'Google sign-in expired. Please try again.',
            );
          }
        });
    };

    window.__relayCompleteNativeGoogleAuth = (code: string) => {
      consumeCode(code);
    };

    try {
      const pendingRaw = window.RelayNative?.consumePendingGoogleAuth?.();
      if (pendingRaw) {
        const parsed = JSON.parse(pendingRaw) as { code?: unknown };
        if (typeof parsed?.code === 'string' && parsed.code) consumeCode(parsed.code);
      }
    } catch {
      // Ignore malformed native handoff payloads.
    }

    const onReturn = () => {
      window.setTimeout(() => {
        if (!cancelled) setLoading(false);
      }, 1800);
    };
    window.addEventListener('focus', onReturn);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onReturn);
      if (window.__relayCompleteNativeGoogleAuth) {
        delete window.__relayCompleteNativeGoogleAuth;
      }
    };
  }, [isNativeGoogle, handleCredential]);

  useEffect(() => {
    let active = true;
    apiFetch<AuthProvidersDTO>('/api/auth/providers')
      .then((res) => {
        if (active) setProvider(res.google);
      })
      .catch(() => {
        if (active) setProvider({ enabled: false, clientId: null });
      });
    return () => {
      active = false;
    };
  }, []);

  const mountOfficialButton = useCallback(
    async (clientId: string) => {
      await loadGsiScript();
      const host = buttonHostRef.current;
      const gsi = window.google?.accounts?.id;
      if (!host || !gsi) {
        throw new Error('Google Sign-In unavailable');
      }
      gsi.initialize({
        client_id: clientId,
        ux_mode: 'popup',
        callback: (res) => {
          if (!res.credential) {
            setLoading(false);
            onErrorRef.current('Google sign-in was cancelled.');
            return;
          }
          handleCredential(res.credential);
        },
      });
      host.innerHTML = '';
      const width = Math.min(340, Math.max(240, host.parentElement?.clientWidth || 320));
      gsi.renderButton(host, {
        type: 'standard',
        theme: resolvedTheme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width,
      });
      setScriptFailed(false);
      setGsiReady(true);
    },
    [handleCredential, resolvedTheme],
  );

  useEffect(() => {
    if (isNativeGoogle || !provider?.enabled || !provider.clientId) return;
    let active = true;
    mountOfficialButton(provider.clientId).catch(() => {
      if (active) {
        setGsiReady(false);
        setScriptFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [isNativeGoogle, provider?.enabled, provider?.clientId, mountOfficialButton]);

  const handleFallbackClick = async () => {
    if (loading) return;
    if (!provider?.enabled || !provider.clientId) {
      onError(
        'Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_ID). Please continue with your phone number or email.',
      );
      return;
    }

    if (isNativeGoogle && window.RelayNative?.startGoogleSignIn) {
      setLoading(true);
      window.RelayNative.startGoogleSignIn(onCredentialRef.current ? 'merge' : 'login');
      return;
    }

    setLoading(true);
    try {
      await mountOfficialButton(provider.clientId);
    } catch {
      setScriptFailed(true);
      onError('Google Sign-In could not load (check ad-blocker/network). You can continue with phone or email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      {!isNativeGoogle ? (
        <div
          ref={buttonHostRef}
          className={
            gsiReady && !loading ? 'flex w-full justify-center overflow-hidden rounded-xl' : 'hidden'
          }
        />
      ) : null}
      {isNativeGoogle || !gsiReady || loading ? (
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleFallbackClick()}
          className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.4 7.3 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.6 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9Z"
              />
            </svg>
          )}
          <span>{loading ? 'Verifying with Google…' : buttonLabel}</span>
        </button>
      ) : null}
      {provider && !provider.enabled ? (
        <p className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
          <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
          <span>Google OAuth activates once GOOGLE_CLIENT_ID is set on the server.</span>
        </p>
      ) : scriptFailed ? (
        <p className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
          <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
          <span>Google button blocked by network/ad-blocker — tap to retry or use phone/email.</span>
        </p>
      ) : null}
    </div>
  );
}
