'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { combineCountryAndPhone, DPDP_NOTICE_VERSION, normalizePhone, registerSchema, type PublicUser } from '@chat/shared';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Mail, Phone } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import { useAuth } from '@/stores/auth';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { COUNTRY_CODES, GoogleSignInButton } from '@/features/auth/GoogleSignInButton';

function SignupFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const setSession = useAuth((s) => s.setSession);

  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [countryCode, setCountryCode] = useState('+91');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [dpdpConsentAccepted, setDpdpConsentAccepted] = useState(false);
  const [ageConfirmed18Plus, setAgeConfirmed18Plus] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const invitedPhoneParam = searchParams.get('phone');
  const refParam = searchParams.get('ref');

  useEffect(() => {
    if (!invitedPhoneParam) return;
    const match = COUNTRY_CODES.find((c) => invitedPhoneParam.startsWith(c.code));
    if (match) {
      setCountryCode(match.code);
      setPhone(invitedPhoneParam.slice(match.code.length));
    } else {
      setPhone(invitedPhoneParam);
    }
    setMode('phone');
  }, [invitedPhoneParam]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Enter your name.');
      nameRef.current?.focus();
      return;
    }

    let payload: {
      name: string;
      phone?: string;
      email?: string;
      password: string;
      dpdpConsentAccepted: boolean;
      dpdpNoticeVersion: string;
      ageConfirmed18Plus: boolean;
    };
    if (mode === 'phone') {
      const combined = combineCountryAndPhone(countryCode, phone);
      const norm = normalizePhone(combined);
      if (!norm) {
        setFormError('Enter a valid phone number.');
        phoneRef.current?.focus();
        return;
      }
      payload = {
        name: name.trim(),
        phone: norm,
        password,
        dpdpConsentAccepted,
        dpdpNoticeVersion: DPDP_NOTICE_VERSION,
        ageConfirmed18Plus,
      };
    } else {
      payload = {
        name: name.trim(),
        email: email.trim(),
        password,
        dpdpConsentAccepted,
        dpdpNoticeVersion: DPDP_NOTICE_VERSION,
        ageConfirmed18Plus,
      };
    }

    if (!dpdpConsentAccepted) {
      setFormError('Please accept the Data Notice to create your account.');
      return;
    }
    if (!ageConfirmed18Plus) {
      setFormError(
        'Please confirm you are 18 or older. Under-18 accounts require verifiable parental consent under India DPDP Rule 10.',
      );
      return;
    }

    const parsed = registerSchema.safeParse(payload);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setFormError(firstIssue?.message ?? 'Please check your details and try again.');
      if (firstIssue?.path[0] === 'password') passwordRef.current?.focus();
      else if (firstIssue?.path[0] === 'email') emailRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiFetch<{ user: PublicUser; accessToken: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      resetClientSessionState(queryClient);
      setSession({ user: result.user, accessToken: result.accessToken });
      router.replace('/chat');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'PHONE_TAKEN') {
          setFormError('An account with this phone number already exists. Try signing in instead.');
        } else if (err.code === 'EMAIL_TAKEN') {
          setFormError('An account with this email already exists. Try signing in instead.');
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Unable to reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <BrandMark size="md" className="mb-4" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Create your account</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {refParam
            ? 'Your friend invited you — sign up to connect right away.'
            : 'Join allgood? with your phone number in seconds.'}
        </p>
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
        <div className="flex flex-col gap-1.5">
          <label htmlFor="signup-name" className="sr-only">
            Name
          </label>
          <Input
            ref={nameRef}
            id="signup-name"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="Your full name"
            maxLength={50}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setFormError(null);
            }}
            className="h-11 rounded-xl"
          />
        </div>

        {mode === 'phone' ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="signup-phone" className="sr-only">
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
                id="signup-phone"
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
            <label htmlFor="signup-email" className="sr-only">
              Email
            </label>
            <Input
              ref={emailRef}
              id="signup-email"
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

        <div className="flex flex-col gap-1">
          <label htmlFor="signup-password" className="sr-only">
            Password
          </label>
          <div className="relative">
            <Input
              ref={passwordRef}
              id="signup-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              placeholder="Create a password (8+ chars)"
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

        <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <p className="font-semibold text-foreground">Data Notice (India DPDP Rule 3)</p>
          <ul className="list-disc space-y-0.5 pl-4">
            <li>
              <strong className="text-foreground">Name:</strong> shown on your profile and chats.
            </li>
            <li>
              <strong className="text-foreground">Phone / Email:</strong> account login and contact discovery.
            </li>
            <li>
              <strong className="text-foreground">Password:</strong> stored only as a bcrypt hash.
            </li>
          </ul>
          <p>
            Withdraw optional consents, export data, delete your account, or submit a grievance anytime in{' '}
            <Link href="/privacy" className="font-medium text-primary hover:underline">
              Privacy &amp; Settings
            </Link>
            .
          </p>
          <label className="flex cursor-pointer items-start gap-2 pt-1 text-foreground">
            <input
              id="signup-dpdp-consent"
              type="checkbox"
              checked={dpdpConsentAccepted}
              onChange={(e) => {
                setDpdpConsentAccepted(e.target.checked);
                setFormError(null);
              }}
              className="mt-0.5 size-3.5 shrink-0 accent-primary"
            />
            <span>
              I consent to allgood? processing my account details for messaging and calling as described above.
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-foreground">
            <input
              id="signup-age-confirm"
              type="checkbox"
              checked={ageConfirmed18Plus}
              onChange={(e) => {
                setAgeConfirmed18Plus(e.target.checked);
                setFormError(null);
              }}
              className="mt-0.5 size-3.5 shrink-0 accent-primary"
            />
            <span>
              I confirm I am 18 years or older (verifiable parental consent is required under DPDP Rule 10 for minors).
            </span>
          </label>
        </div>

        <Button
          type="submit"
          disabled={submitting}
          className="mt-1 h-11 w-full rounded-xl bg-[#075E54] text-white hover:bg-[#054c44] dark:bg-[#179c67] dark:text-[#041913] dark:hover:bg-[#1ab376]"
        >
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Creating account…</span>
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
        Already signed up with Email or Google? Sign in and add your phone in Settings instead of creating a second account.
      </p>

      <p className="mt-2 text-center text-[11px] leading-relaxed text-muted-foreground">
        By continuing, you agree to allgood?&apos;s{' '}
        <Link href="/terms" className="font-medium text-primary hover:underline">
          Terms of Service
        </Link>{' '}
        and{' '}
        <Link href="/privacy" className="font-medium text-primary hover:underline">
          Privacy Policy
        </Link>
        .
      </p>

      <div className="mt-5 flex flex-col gap-2.5 border-t border-border pt-4 text-center text-sm">
        <p className="text-muted-foreground">
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-primary hover:underline">
            Sign in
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

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 w-full max-w-sm items-center justify-center rounded-3xl border border-border bg-card">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      }
    >
      <SignupFormInner />
    </Suspense>
  );
}
