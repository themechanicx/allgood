'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { loginSchema, normalizePhone, type PublicUser } from '@chat/shared';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Mail, Phone } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import { useAuth } from '@/stores/auth';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { COUNTRY_CODES, GoogleSignInButton } from '@/features/auth/GoogleSignInButton';

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setSession = useAuth((s) => s.setSession);

  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (mode === 'phone') {
      const combined = phone.trim().startsWith('+') ? phone.trim() : `${countryCode}${phone.replace(/\D/g, '')}`;
      const norm = normalizePhone(combined);
      if (!norm) {
        setFormError('Enter a valid phone number.');
        phoneRef.current?.focus();
        return;
      }
      if (!password) {
        setFormError('Enter your password.');
        passwordRef.current?.focus();
        return;
      }
      const parsed = loginSchema.safeParse({ phone: norm, password });
      if (!parsed.success) {
        setFormError('Please check your phone number and password.');
        return;
      }
      setSubmitting(true);
      try {
        const result = await apiFetch<{ user: PublicUser; accessToken: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify(parsed.data),
        });
        resetClientSessionState(queryClient);
        setSession({ user: result.user, accessToken: result.accessToken });
        router.replace('/chat');
      } catch (err) {
        setFormError(
          err instanceof ApiError
            ? err.code === 'INVALID_CREDENTIALS'
              ? 'Incorrect phone number or password. Please try again.'
              : err.message
            : 'Unable to reach the server. Please try again.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFormError('Enter a valid email address and password.');
      emailRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{ user: PublicUser; accessToken: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      resetClientSessionState(queryClient);
      setSession({ user: result.user, accessToken: result.accessToken });
      router.replace('/chat');
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.code === 'INVALID_CREDENTIALS'
            ? 'Incorrect email or password. Please try again.'
            : err.message
          : 'Unable to reach the server. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <BrandMark size="md" className="mb-4" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Welcome Back</h1>
        <p className="mt-1 text-sm text-muted-foreground">Sign in to continue to Relay</p>
      </div>

      {formError ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-danger-border bg-danger-bg px-3 py-2.5 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3.5">
        {mode === 'phone' ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-phone" className="sr-only">
              Phone number
            </label>
            <div className="flex items-stretch overflow-hidden rounded-xl border border-input bg-card focus-within:ring-2 focus-within:ring-ring">
              <select
                aria-label="Country code"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="border-r border-border bg-muted/60 px-2.5 text-sm font-medium text-foreground focus:outline-none"
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                ref={phoneRef}
                id="login-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="Enter your phone number"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setFormError(null);
                }}
                className="h-11 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-email" className="sr-only">
              Email
            </label>
            <Input
              ref={emailRef}
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFormError(null);
              }}
              className="h-11 rounded-xl"
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="login-password" className="sr-only">
            Password
          </label>
          <div className="relative">
            <Input
              ref={passwordRef}
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              className="h-11 rounded-xl pr-11"
              onChange={(e) => {
                setPassword(e.target.value);
                setFormError(null);
              }}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute top-1/2 right-1 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          disabled={submitting}
          className="mt-1 h-11 w-full rounded-xl bg-[#075E54] text-white hover:bg-[#054c44] dark:bg-[#179c67] dark:text-[#041913] dark:hover:bg-[#1ab376]"
        >
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Signing in…</span>
            </>
          ) : (
            <span>Continue</span>
          )}
        </Button>
      </form>

      <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        <span>or</span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <div className="flex flex-col gap-2.5">
        <GoogleSignInButton onError={setFormError} />

        <button
          type="button"
          onClick={() => {
            setMode((m) => (m === 'phone' ? 'email' : 'phone'));
            setFormError(null);
          }}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {mode === 'phone' ? (
            <>
              <Mail className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Continue with Email</span>
            </>
          ) : (
            <>
              <Phone className="size-4 text-primary" aria-hidden="true" />
              <span>Continue with Phone Number</span>
            </>
          )}
        </button>
      </div>

      <p className="mt-5 text-center text-[11px] leading-relaxed text-muted-foreground">
        By continuing, you agree to Relay&apos;s Terms of Service and Privacy Policy.
      </p>

      <div className="mt-5 flex flex-col gap-2.5 border-t border-border pt-4 text-center text-sm">
        <p className="text-muted-foreground">
          New to Relay?{' '}
          <Link href="/signup" className="font-semibold text-primary hover:underline">
            Create an account
          </Link>
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <span>Try interactive demo</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
