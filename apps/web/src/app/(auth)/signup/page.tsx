'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { registerSchema, type PublicUser } from '@chat/shared';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import { resetClientSessionState } from '@/lib/resetSession';
import { useAuth } from '@/stores/auth';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface FieldErrors {
  name?: string;
  email?: string;
  password?: string;
}

function validateField(field: keyof FieldErrors, value: string): string | undefined {
  if (field === 'name') {
    const res = registerSchema.shape.name.safeParse(value);
    return res.success ? undefined : 'Enter a display name (1–50 characters).';
  }
  if (field === 'email') {
    const res = registerSchema.shape.email.safeParse(value);
    return res.success ? undefined : 'Enter an email address in the format you@example.com.';
  }
  const res = registerSchema.shape.password.safeParse(value);
  return res.success ? undefined : 'Password must be at least 8 characters.';
}

export default function SignupPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setSession = useAuth((s) => s.setSession);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState<{ name?: boolean; email?: boolean; password?: boolean }>({});
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleBlur = (field: keyof FieldErrors, value: string) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setFieldErrors((prev) => ({ ...prev, [field]: validateField(field, value) }));
  };

  const handleChange = (field: keyof FieldErrors, value: string) => {
    if (field === 'name') {
      setName(value);
    } else if (field === 'email') {
      setEmail(value);
    } else {
      setPassword(value);
    }
    setFormError(null);
    if (touched[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: validateField(field, value) }));
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const nextErrors: FieldErrors = {
      name: validateField('name', name),
      email: validateField('email', email),
      password: validateField('password', password),
    };
    setTouched({ name: true, email: true, password: true });
    setFieldErrors(nextErrors);

    if (nextErrors.name) {
      nameRef.current?.focus();
      return;
    }
    if (nextErrors.email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return;
    }

    const parsed = registerSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      setFormError('Please check your details and try again.');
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
        setFormError(
          err.code === 'EMAIL_TAKEN'
            ? 'An account with this email already exists. Try signing in instead.'
            : err.message,
        );
      } else {
        setFormError('Unable to reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex flex-col gap-2">
        <BrandMark size="md" showWordmark={false} className="mb-1" />
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Create your account</h1>
        <p className="text-sm text-muted-foreground">Start messaging in seconds with Relay.</p>
      </div>

      {formError ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="signup-name" className="text-sm font-medium text-foreground">
            Name
          </label>
          <Input
            ref={nameRef}
            id="signup-name"
            name="name"
            type="text"
            autoComplete="name"
            enterKeyHint="next"
            required
            maxLength={50}
            placeholder="Your name"
            value={name}
            aria-invalid={fieldErrors.name ? 'true' : 'false'}
            aria-describedby={fieldErrors.name ? 'signup-name-error' : undefined}
            onChange={(e) => handleChange('name', e.target.value)}
            onBlur={(e) => handleBlur('name', e.target.value)}
          />
          {fieldErrors.name ? (
            <p id="signup-name-error" className="flex items-start gap-1.5 text-xs text-danger">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{fieldErrors.name}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="signup-email" className="text-sm font-medium text-foreground">
            Email
          </label>
          <Input
            ref={emailRef}
            id="signup-email"
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            enterKeyHint="next"
            required
            placeholder="you@example.com"
            value={email}
            aria-invalid={fieldErrors.email ? 'true' : 'false'}
            aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
            onChange={(e) => handleChange('email', e.target.value)}
            onBlur={(e) => handleBlur('email', e.target.value)}
          />
          {fieldErrors.email ? (
            <p id="signup-email-error" className="flex items-start gap-1.5 text-xs text-danger">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{fieldErrors.email}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="signup-password" className="text-sm font-medium text-foreground">
            Password
          </label>
          <p id="signup-password-hint" className="text-xs text-muted-foreground">
            At least 8 characters.
          </p>
          <div className="relative">
            <Input
              ref={passwordRef}
              id="signup-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              enterKeyHint="done"
              required
              minLength={8}
              maxLength={128}
              placeholder="Create a password"
              value={password}
              className="pr-11"
              aria-invalid={fieldErrors.password ? 'true' : 'false'}
              aria-describedby={
                fieldErrors.password
                  ? 'signup-password-hint signup-password-error'
                  : 'signup-password-hint'
              }
              onChange={(e) => handleChange('password', e.target.value)}
              onBlur={(e) => handleBlur('password', e.target.value)}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute top-1/2 right-1 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring"
            >
              {showPassword ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {fieldErrors.password ? (
            <p id="signup-password-error" className="flex items-start gap-1.5 text-xs text-danger">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{fieldErrors.password}</span>
            </p>
          ) : null}
        </div>

        <Button type="submit" disabled={submitting} className="mt-1 w-full">
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Creating account…</span>
            </>
          ) : (
            <span>Create account</span>
          )}
        </Button>
      </form>

      <div className="mt-6 flex flex-col gap-3 border-t border-border pt-5 text-center text-sm">
        <p className="text-muted-foreground">
          Already have an account?{' '}
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Sign in
          </Link>
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span>Try interactive demo</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
