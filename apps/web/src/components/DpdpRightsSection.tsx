'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { DpdpConsentDTO, DpdpPolicyDTO, DpdpRequestDTO, DpdpRequestType } from '@chat/shared';
import { ChevronDown, FileCheck2, Loader2, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/stores/auth';

const REQUEST_LABELS: Record<DpdpRequestType, string> = {
  access: 'Data Access (copy of data)',
  correction: 'Correction / Update',
  erasure: 'Account Erasure',
  withdraw_consent: 'Withdraw Consent',
  nomination: 'Nomination Request',
  grievance: 'Privacy Grievance',
};

export function DpdpRightsSection() {
  const user = useAuth((s) => s.user);
  const accessToken = useAuth((s) => s.accessToken);
  const setSession = useAuth((s) => s.setSession);
  const tabScopedDemo = useAuth((s) => s.tabScopedDemo);

  const [policy, setPolicy] = useState<DpdpPolicyDTO | null>(null);
  const [consent, setConsent] = useState<DpdpConsentDTO | null>(null);
  const [requests, setRequests] = useState<DpdpRequestDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);

  const [nomineeName, setNomineeName] = useState('');
  const [nomineeContact, setNomineeContact] = useState('');
  const [savingNominee, setSavingNominee] = useState(false);

  const [reqType, setReqType] = useState<DpdpRequestType>('grievance');
  const [reqDetails, setReqDetails] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || !user || user.isDemo || user.isGuest) return;
    setLoading(true);
    void Promise.all([
      apiFetch<DpdpPolicyDTO>('/api/dpdp/policy', { skipAuthRefresh: true }).catch(() => null),
      apiFetch<DpdpConsentDTO>('/api/dpdp/consent').catch(() => null),
      apiFetch<DpdpRequestDTO[]>('/api/dpdp/requests').catch(() => []),
    ])
      .then(([pol, con, reqs]) => {
        if (pol) setPolicy(pol);
        if (con) {
          setConsent(con);
          setNomineeName(con.nomineeName ?? '');
          setNomineeContact(con.nomineeContact ?? '');
        }
        if (Array.isArray(reqs)) setRequests(reqs);
      })
      .finally(() => setLoading(false));
  }, [open, user]);

  if (!user || user.isDemo || user.isGuest) return null;

  const updateOptionalConsent = async (
    patch: Partial<DpdpConsentDTO['optionalConsents']>,
  ) => {
    setSavingConsent(true);
    try {
      const next = await apiFetch<DpdpConsentDTO>('/api/dpdp/consent', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setConsent(next);
      if (patch.scamShieldGuardian === false && accessToken) {
        setSession({
          user: { ...user, guardianUserId: null, guardianName: null },
          accessToken,
          tabScopedDemo,
        });
      }
      toast.success('DPDP consent preference updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update consent');
    } finally {
      setSavingConsent(false);
    }
  };

  const handleSaveNominee = async () => {
    setSavingNominee(true);
    try {
      const next = await apiFetch<DpdpConsentDTO>('/api/dpdp/nominee', {
        method: 'PUT',
        body: JSON.stringify({
          nomineeName: nomineeName.trim() || null,
          nomineeContact: nomineeContact.trim() || null,
        }),
      });
      setConsent(next);
      setNomineeName(next.nomineeName ?? '');
      setNomineeContact(next.nomineeContact ?? '');
      toast.success(next.nomineeName ? 'Nominee saved' : 'Nominee cleared');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save nominee');
    } finally {
      setSavingNominee(false);
    }
  };

  const handleSubmitRequest = async () => {
    if (reqDetails.trim().length < 5) {
      toast.error('Please enter at least 5 characters describing your request.');
      return;
    }
    setSubmittingReq(true);
    try {
      const created = await apiFetch<DpdpRequestDTO>('/api/dpdp/requests', {
        method: 'POST',
        body: JSON.stringify({
          type: reqType,
          details: reqDetails.trim(),
          ...(reqEmail.trim() ? { contactEmail: reqEmail.trim() } : {}),
        }),
      });
      setRequests((prev) => [created, ...prev].slice(0, 30));
      setReqDetails('');
      toast.success(`Request submitted (${created.ticketId})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not submit request');
    } finally {
      setSubmittingReq(false);
    }
  };

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="group rounded-xl border border-border bg-muted/25 p-3 text-xs"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <FileCheck2 className="size-4 text-primary" aria-hidden="true" />
          India DPDP Data Rights &amp; Grievance
        </span>
        <ChevronDown
          className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
        {loading ? (
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading your DPDP preferences…
          </p>
        ) : null}

        {policy?.breachNotice ? (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-900 dark:text-rose-200">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{policy.breachNotice}</span>
          </div>
        ) : null}

        <div className="rounded-lg border border-border bg-background/70 p-2.5 text-[11px] text-muted-foreground">
          <p className="font-medium text-foreground">
            Consent receipt · Notice {consent?.noticeVersion ?? policy?.noticeVersion ?? 'dpdp-2025-v1'}
          </p>
          <p className="mt-0.5">
            {consent?.consentedAt
              ? `Consented on ${new Date(consent.consentedAt).toLocaleString()}`
              : 'Account created prior to DPDP notice receipt capture'}
            {consent?.ageConfirmed18Plus ? ' · 18+ confirmed' : ''}
          </p>
          <p className="mt-1">
            Self-service <strong className="text-foreground">Data Export</strong> is in Profile → Backup and{' '}
            <strong className="text-foreground">Account Erasure</strong> is in Security → Danger Zone.{' '}
            <Link href="/privacy" className="font-medium text-primary hover:underline">
              Full DPDP notice
            </Link>
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="font-medium text-foreground">Optional processing consents (withdraw anytime)</p>
          {(
            [
              {
                key: 'aiAndTranslation' as const,
                label: 'Cloud AI & Live Dub translation',
                desc: 'Withdrawing blocks server-side translation & AI drafting.',
                value: consent?.optionalConsents.aiAndTranslation ?? true,
              },
              {
                key: 'pushNotifications' as const,
                label: 'Push & native background alerts',
                desc: 'Withdrawing clears push tokens and disconnects background streams.',
                value: consent?.optionalConsents.pushNotifications ?? true,
              },
              {
                key: 'scamShieldGuardian' as const,
                label: 'Family Scam Shield guardian alerts',
                desc: 'Withdrawing clears your linked adult alert guardian.',
                value: consent?.optionalConsents.scamShieldGuardian ?? true,
              },
            ] as const
          ).map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-background/60 p-2"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-foreground">{item.label}</p>
                <p className="text-[10px] text-muted-foreground">{item.desc}</p>
              </div>
              <input
                type="checkbox"
                disabled={savingConsent}
                checked={item.value}
                onChange={(e) => void updateOptionalConsent({ [item.key]: e.target.checked })}
                className="size-4 shrink-0 accent-primary"
              />
            </label>
          ))}
        </div>

        <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-2.5">
          <p className="font-medium text-foreground">Right to Nominate (DPDP Section 14)</p>
          <p className="text-[10px] text-muted-foreground">
            Designate a trusted person who may exercise your data rights if you are incapacitated.
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <Input
              aria-label="Nominee full name"
              value={nomineeName}
              onChange={(e) => setNomineeName(e.target.value)}
              placeholder="Nominee full name"
              maxLength={80}
              className="h-8 text-xs"
            />
            <Input
              aria-label="Nominee email or phone"
              value={nomineeContact}
              onChange={(e) => setNomineeContact(e.target.value)}
              placeholder="Nominee email or phone"
              maxLength={160}
              className="h-8 text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={savingNominee}
            onClick={() => void handleSaveNominee()}
            className="h-7 text-[11px]"
          >
            {savingNominee ? 'Saving…' : 'Save nominee'}
          </Button>
        </div>

        <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-2.5">
          <p className="font-medium text-foreground">Submit rights request or grievance (Rule 14)</p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <select
              aria-label="DPDP request type"
              value={reqType}
              onChange={(e) => setReqType(e.target.value as DpdpRequestType)}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            >
              {(Object.keys(REQUEST_LABELS) as DpdpRequestType[]).map((k) => (
                <option key={k} value={k}>
                  {REQUEST_LABELS[k]}
                </option>
              ))}
            </select>
            <Input
              aria-label="Reply email (optional)"
              type="email"
              value={reqEmail}
              onChange={(e) => setReqEmail(e.target.value)}
              placeholder="Reply email (optional)"
              className="h-8 text-xs"
            />
          </div>
          <textarea
            aria-label="Request details"
            value={reqDetails}
            onChange={(e) => setReqDetails(e.target.value)}
            maxLength={1500}
            rows={2}
            placeholder="Describe your request or grievance…"
            className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-muted-foreground">
              Officer:{' '}
              {policy ? (
                <a
                  href={`mailto:${policy.privacyContact.email}`}
                  className="font-medium text-primary hover:underline"
                >
                  {policy.privacyContact.email}
                </a>
              ) : (
                'privacy@allgood-app.example'
              )}{' '}
              (SLA {policy?.privacyContact.grievanceSlaDays ?? 30}d)
            </span>
            <Button
              type="button"
              size="sm"
              disabled={submittingReq || reqDetails.trim().length < 5}
              onClick={() => void handleSubmitRequest()}
              className="h-7 text-[11px]"
            >
              {submittingReq ? 'Submitting…' : 'Submit ticket'}
            </Button>
          </div>
          {requests.length > 0 ? (
            <ul className="max-h-32 divide-y divide-border overflow-y-auto rounded-md border border-border text-[10px]">
              {requests.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-foreground">{r.ticketId}</span>
                    <span className="ml-1.5 text-muted-foreground">{REQUEST_LABELS[r.type]}</span>
                  </div>
                  <span className="shrink-0 rounded-full border border-border px-1.5 py-0.5 uppercase text-muted-foreground">
                    {r.status}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </details>
  );
}
