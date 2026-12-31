import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Terms governing use of the allgood? real-time messaging platform.',
};

export default function TermsPage() {
  return (
    <main className="min-h-dvh bg-background px-6 py-12 text-foreground">
      <article className="mx-auto max-w-3xl space-y-6">
        <header>
          <Link href="/" className="text-xs font-semibold text-primary hover:underline">
            ← Back to allgood?
          </Link>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">Terms of Service</h1>
          <p className="mt-1 text-xs text-muted-foreground">Last updated: December 29, 2026</p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">1. Acceptance of Terms</h2>
          <p>
            By accessing or creating an account on allgood?, you agree to these Terms of Service and
            our{' '}
            <Link href="/privacy" className="font-medium text-primary hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            2. Age Eligibility (India DPDP Rule 10)
          </h2>
          <p>
            allgood? accounts are intended for users aged 18 years or older. Under-18 accounts require
            verifiable parental consent under India&apos;s DPDP Rules 2025 and are not yet enabled
            for self-signup.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">3. Account Security</h2>
          <p>
            You are responsible for maintaining the confidentiality of your password, two-step PIN,
            passkeys, and linked devices. Do not share verification codes or access tokens with
            others.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">4. Acceptable Use</h2>
          <p>
            You must not use allgood? for spam, automated abuse, harassment, phishing, impersonation,
            or illegal distribution of content. We enforce rate limits and abuse reporting tools to
            protect the community.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">5. Service Availability</h2>
          <p>
            allgood? is provided on an &ldquo;as is&rdquo; basis. Maintenance windows or upstream
            provider outages may temporarily pause specific features such as AI helpers, media
            uploads, or calling. Real-time readiness is published on{' '}
            <Link href="/status" className="font-medium text-primary hover:underline">
              /status
            </Link>
            .
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">6. Termination</h2>
          <p>
            You may delete your account at any time from Settings → Security. We may suspend
            accounts that violate these terms or threaten platform security.
          </p>
        </section>
      </article>
    </main>
  );
}
