import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy & India DPDP Notice',
  description:
    'How allgood? collects, protects, retains, exports, and deletes your personal data under India DPDP Rules 2025.',
};

const privacyContactName =
  process.env.NEXT_PUBLIC_PRIVACY_CONTACT_NAME || 'allgood? Privacy & Grievance Desk';
const privacyContactEmail =
  process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL || 'privacy@allgood-app.example';

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-background px-6 py-12 text-foreground">
      <article className="mx-auto max-w-3xl space-y-6">
        <header>
          <Link href="/" className="text-xs font-semibold text-primary hover:underline">
            ← Back to allgood?
          </Link>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">
            Privacy Policy &amp; India DPDP Notice
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Notice version: <span className="font-mono">dpdp-2025-v1</span> · Last updated: December 31, 2026
          </p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            1. Itemized Notice &amp; Consent (DPDP Rule 3)
          </h2>
          <p>
            Before creating an account, allgood? shows an itemized notice explaining exactly what
            personal data is collected and why:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-foreground">Name &amp; optional username/bio/avatar:</strong>{' '}
              displayed to your contacts and conversation members so people recognize you.
            </li>
            <li>
              <strong className="text-foreground">Phone number or email address:</strong> account
              authentication, duplicate-account merging, and contact discovery.
            </li>
            <li>
              <strong className="text-foreground">Password &amp; two-step PIN:</strong> stored only
              as bcrypt hashes; refresh tokens are stored as SHA-256 hashes in HttpOnly cookies.
            </li>
          </ul>
          <p>
            Where registered Consent Managers become interoperable under{' '}
            <strong className="text-foreground">Rule 4</strong>, allgood? will accept standard
            consent-withdrawal instructions submitted through our Privacy &amp; Grievance channel.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            2. Messages, Zero-Leak Vault &amp; E2EE (Rule 6 Safeguards)
          </h2>
          <p>
            Standard chats, media uploads, stories, and communities are stored to deliver your
            messages across sessions. Secret Chats use client-side ECDH P-256 + AES-256-GCM
            encryption so message bodies remain unreadable to the server. Zero-Leak Vault items
            enforce view budgets, expiry timers, and remote kill-switch revocation.
          </p>
          <p>
            Security safeguards include role/membership isolation, rate limiting, Content Security
            Policy headers, HSTS, signed time-limited upload URLs, SSRF protection, and structured
            security audit logging.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            3. Retention &amp; Erasure Schedule (Rules 6(1)(e) &amp; 8(3))
          </h2>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/50 text-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Record Category</th>
                  <th className="px-3 py-2 font-semibold">Purpose &amp; Legal Basis</th>
                  <th className="px-3 py-2 font-semibold">Retention &amp; Erasure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="px-3 py-2 font-medium text-foreground">Account profile &amp; keys</td>
                  <td className="px-3 py-2">Messaging, auth &amp; contact sync (consent)</td>
                  <td className="px-3 py-2">Erased immediately on account deletion</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-medium text-foreground">
                    Security &amp; processing logs (AuditLog)
                  </td>
                  <td className="px-3 py-2">Security monitoring &amp; DPDP Rules 6(1)(e) / 8(3)</td>
                  <td className="px-3 py-2">Retained 365 days, then auto-purged via TTL</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-medium text-foreground">DPDP rights tickets</td>
                  <td className="px-3 py-2">Grievance &amp; compliance audit trail</td>
                  <td className="px-3 py-2">Retained 455 days (~15 months), then auto-purged</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-medium text-foreground">Inactive accounts</td>
                  <td className="px-3 py-2">Purpose limitation (Rule 8)</td>
                  <td className="px-3 py-2">
                    48-hour notice before scheduled erasure after 3 years of inactivity
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            4. Personal Data Breach Notification (Rule 7)
          </h2>
          <p>
            If a personal data breach occurs, allgood? notifies affected users without delay through
            in-app banners, contact details, and{' '}
            <Link href="/status" className="font-medium text-primary hover:underline">
              System Status
            </Link>
            , and submits a detailed incident update to the Data Protection Board of India within
            72 hours (or any allowed extension).
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            5. Children&apos;s Data &amp; 18+ Eligibility (Rules 10–12)
          </h2>
          <p>
            allgood? accounts are currently restricted to individuals aged <strong className="text-foreground">18 and older</strong>{' '}
            until verifiable parental consent (Rule 10) and verified lawful guardianship (Rule 11)
            workflows are formally integrated. Accounts reported as belonging to minors without
            required verification will be suspended and erased promptly.
          </p>
          <p>
            Note: the <strong className="text-foreground">Family Scam Shield Guardian</strong> is an
            optional adult scam-alert contact chosen by the user and is not a legal guardian
            verification mechanism under DPDP Rules 10 or 11.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            6. Cross-Border Service Providers (Rule 15)
          </h2>
          <p>
            Optional and core infrastructure providers may process data outside India, subject to
            any restrictions notified by the Central Government of India:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-foreground">Core hosting:</strong> Vercel (web CDN), Render
              (API &amp; WebSockets), MongoDB Atlas (database), Redis (cache &amp; rate limiting).
            </li>
            <li>
              <strong className="text-foreground">Optional user-triggered services:</strong>{' '}
              Cloudflare R2 (attachments), Google Sign-In / FCM / Gemini AI, MyMemory Translation
              API (Live Dub fallback), and Tenor GIF Search.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">
            7. Your DPDP Rights &amp; Grievance Redressal (Rules 9 &amp; 14)
          </h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-foreground">Access &amp; Portability:</strong> download a JSON
              copy from Settings → Profile → Backup.
            </li>
            <li>
              <strong className="text-foreground">Correction:</strong> edit your profile fields in
              Settings → Profile.
            </li>
            <li>
              <strong className="text-foreground">Withdraw Optional Consent:</strong> toggle Cloud
              AI / Live Dub, Push Notifications, or Family Scam Shield Guardian anytime in Settings
              → Privacy → India DPDP Data Rights.
            </li>
            <li>
              <strong className="text-foreground">Nomination &amp; Grievance Ticket:</strong> assign
              a nominee or submit a tracked DPDP ticket right inside Settings → Privacy.
            </li>
            <li>
              <strong className="text-foreground">Erasure:</strong> delete your account anytime in
              Settings → Security → Delete account.
            </li>
          </ul>
          <p>
            <strong className="text-foreground">Privacy &amp; Grievance Contact (Rule 9):</strong>{' '}
            {privacyContactName} —{' '}
            <a
              href={`mailto:${privacyContactEmail}`}
              className="font-medium text-primary hover:underline"
            >
              {privacyContactEmail}
            </a>{' '}
            (target response within 30 days). If your grievance remains unresolved, you have the
            right to approach the Data Protection Board of India once operational.
          </p>
        </section>

        <section className="space-y-2 rounded-lg border border-border bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
          <h2 className="text-sm font-semibold text-foreground">
            Phased Commencement &amp; Legal Notice
          </h2>
          <p>
            Under the DPDP Rules 2025 phased schedule reviewed on 29 November 2026: 8 rules (1, 2,
            4, and 17–21) have commenced (Rule 4 Consent Manager commenced November 2026), and the
            remaining 15 rules commence eighteen months after Gazette publication (May 2027). The
            provision for imposing a penalty of up to Rs 250 crore is not in force yet. This page
            is a product compliance notice, not formal legal advice.
          </p>
        </section>
      </article>
    </main>
  );
}
