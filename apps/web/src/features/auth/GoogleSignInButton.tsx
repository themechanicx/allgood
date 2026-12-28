'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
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
            callback: (res: GoogleIdentityCredential) => void;
          }) => void;
          prompt: (cb?: (n: { isNotDisplayed?: () => boolean; isSkippedMoment?: () => boolean }) => void) => void;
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

export function GoogleSignInButton({ onError }: { onError: (msg: string) => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setSession = useAuth((s) => s.setSession);
  const [provider, setProvider] = useState<AuthProvidersDTO['google'] | null>(null);
  const [loading, setLoading] = useState(false);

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

  const handleClick = async () => {
    if (loading) return;
    if (!provider?.enabled || !provider.clientId) {
      onError(
        'Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_ID). Please continue with your phone number or email.',
      );
      return;
    }

    setLoading(true);
    try {
      if (!window.google?.accounts?.id) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://accounts.google.com/gsi/client';
          script.async = true;
          script.defer = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Failed to load Google Sign-In'));
          document.head.appendChild(script);
        });
      }

      window.google?.accounts?.id?.initialize({
        client_id: provider.clientId,
        callback: (res) => {
          if (!res.credential) {
            setLoading(false);
            onError('Google sign-in was cancelled.');
            return;
          }
          apiFetch<{ user: PublicUser; accessToken: string }>('/api/auth/google', {
            method: 'POST',
            body: JSON.stringify({ idToken: res.credential }),
          })
            .then((authRes) => {
              resetClientSessionState(queryClient);
              setSession({ user: authRes.user, accessToken: authRes.accessToken });
              router.replace('/chat');
            })
            .catch((err) => {
              onError(err instanceof ApiError ? err.message : 'Google sign-in failed.');
              setLoading(false);
            });
        },
      });
      window.google?.accounts?.id?.prompt((notification) => {
        if (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) {
          setLoading(false);
          onError('Google prompt was blocked by the browser. Please allow popups or use phone/email.');
        }
      });
    } catch {
      setLoading(false);
      onError('Could not load Google Sign-In. Please continue with phone number or email.');
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleClick()}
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
        <span>Continue with Google</span>
      </button>
      {provider && !provider.enabled ? (
        <p className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
          <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
          <span>Google OAuth activates once GOOGLE_CLIENT_ID is set on the server.</span>
        </p>
      ) : null}
    </div>
  );
}
