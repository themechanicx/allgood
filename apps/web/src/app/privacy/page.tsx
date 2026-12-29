import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'How Relay collects, protects, exports, and deletes your personal data.',
};

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-background px-6 py-12 text-foreground">
      <article className="mx-auto max-w-3xl space-y-6">
        <header>
          <Link href="/" className="text-xs font-semibold text-primary hover:underline">
            ← Back to Relay
          </Link>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="mt-1 text-xs text-muted-foreground">Last updated: December 29, 2026</p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">1. Information We Collect</h2>
          <p>
            When you create a Relay account, we store the profile fields you provide such as your
            name, email address or phone number, optional username, avatar, and privacy settings.
            Authentication passwords are hashed using bcrypt, and refresh tokens are stored as
            SHA-256 hashes inside HttpOnly cookies.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">2. Messages, Vault &amp; E2EE</h2>
          <p>
            Standard chats, media uploads, stories, and communities are stored to deliver your
            messages across sessions. Secret Chats use client-side ECDH P-256 + AES-256-GCM
            encryption so message bodies stay unreadable to the server. Zero-Leak Vault items track
            view budgets, expiration timers, and capture alerts on your behalf and can be remotely
            revoked at any time.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">3. Optional Third-Party Services</h2>
          <p>
            Optional translation (Live Dub), AI helpers, GIF search, push notifications (Web Push
            and Firebase Cloud Messaging), and Google Sign-In only receive the minimum data needed
            to fulfill the action you trigger. Family Scam Shield runs local pattern checks and only
            notifies your chosen guardian when you opt in.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">4. Your Data Rights &amp; Deletion</h2>
          <p>
            You can export a JSON copy of your Relay data at any time from Settings → Storage &amp;
            Backup. You can permanently delete your account from Settings → Security → Delete
            account, which removes your credentials, tokens, device keys, backups, stories, owned
            records, and avatar while scrubbing your reference from peer contact lists and chat
            memberships.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">5. Security &amp; Status</h2>
          <p>
            We protect API routes with rate limiting, strict authentication and membership checks,
            request correlation IDs, and security headers. Live platform availability is visible on
            the{' '}
            <Link href="/status" className="font-medium text-primary hover:underline">
              System Status
            </Link>{' '}
            page.
          </p>
        </section>
      </article>
    </main>
  );
}
