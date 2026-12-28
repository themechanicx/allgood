'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type {
  AddContactByPhoneResultDTO,
  LookupPhonesResultDTO,
  PhoneInviteDTO,
  PublicUser,
} from '@chat/shared';
import { normalizePhone } from '@chat/shared';
import {
  Check,
  Copy,
  Loader2,
  MessageSquarePlus,
  Phone,
  Search,
  Share2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { COUNTRY_CODES } from '@/features/auth/GoogleSignInButton';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { useCreateDirectConversation } from './useConversations';
import { useUserSearch } from './useUserSearch';

interface NewChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ContactsManager {
  select: (
    properties: Array<'name' | 'tel'>,
    options?: { multiple?: boolean },
  ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
}

function parseVcfPhones(vcfText: string): string[] {
  const phones: string[] = [];
  for (const rawLine of vcfText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^TEL([;:].*)?:/i.test(line)) {
      const value = line.slice(line.indexOf(':') + 1).trim();
      if (value) phones.push(value);
    }
  }
  return Array.from(new Set(phones)).slice(0, 200);
}

export function NewChatDialog({ open, onOpenChange }: NewChatDialogProps) {
  const router = useRouter();
  const isDemo = useAuth((s) => Boolean(s.user?.isDemo));
  const createDirect = useCreateDirectConversation();

  const [tab, setTab] = useState<'phone' | 'search'>('phone');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [friendName, setFriendName] = useState('');
  const [checkingPhone, setCheckingPhone] = useState(false);
  const [phoneResult, setPhoneResult] = useState<AddContactByPhoneResultDTO | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Batch phone import state
  const [importingContacts, setImportingContacts] = useState(false);
  const [importResult, setImportResult] = useState<LookupPhonesResultDTO | null>(null);
  const [pendingInvites, setPendingInvites] = useState<PhoneInviteDTO[]>([]);
  const [savedContacts, setSavedContacts] = useState<PublicUser[]>([]);
  const vcfInputRef = useRef<HTMLInputElement | null>(null);

  // Name / email / username search state
  const [query, setQuery] = useState('');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const { results, isSearching, error } = useUserSearch(query, open && tab === 'search');

  useEffect(() => {
    if (!open) {
      setPhoneInput('');
      setFriendName('');
      setPhoneResult(null);
      setPhoneError(null);
      setImportResult(null);
      setQuery('');
      setPendingUserId(null);
      setCopiedInvite(false);
      return;
    }
    if (!isDemo) {
      apiFetch<PhoneInviteDTO[]>('/api/contacts/invites')
        .then(setPendingInvites)
        .catch(() => setPendingInvites([]));
      apiFetch<PublicUser[]>('/api/contacts')
        .then(setSavedContacts)
        .catch(() => setSavedContacts([]));
    }
  }, [open, isDemo]);

  const handleSelectUser = async (user: PublicUser) => {
    if (pendingUserId) return;
    setPendingUserId(user.id);
    try {
      const conv = await createDirect.mutateAsync({ userId: user.id });
      onOpenChange(false);
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start conversation');
    } finally {
      setPendingUserId(null);
    }
  };

  const handlePhoneLookup = async (e: FormEvent) => {
    e.preventDefault();
    setPhoneError(null);
    setPhoneResult(null);
    setCopiedInvite(false);

    const combined = phoneInput.trim().startsWith('+')
      ? phoneInput.trim()
      : `${countryCode}${phoneInput.replace(/\D/g, '')}`;
    const normalized = normalizePhone(combined);
    if (!normalized) {
      setPhoneError('Enter a valid phone number (e.g. 9876543210 or +919876543210).');
      return;
    }

    setCheckingPhone(true);
    try {
      const res = await apiFetch<AddContactByPhoneResultDTO>('/api/contacts/by-phone', {
        method: 'POST',
        body: JSON.stringify({
          phone: normalized,
          ...(friendName.trim() ? { displayName: friendName.trim() } : {}),
        }),
      });
      setPhoneResult(res);
      if (!res.exists) {
        setPendingInvites((prev) => [
          res.invite,
          ...prev.filter((inv) => inv.phone !== res.invite.phone),
        ]);
      }
    } catch (err) {
      setPhoneError(err instanceof Error ? err.message : 'Could not look up phone number.');
    } finally {
      setCheckingPhone(false);
    }
  };

  const lookupBatchPhones = async (rawPhones: string[]) => {
    if (rawPhones.length === 0) {
      toast.info('No phone numbers found in selected contacts.');
      return;
    }
    setImportingContacts(true);
    try {
      const res = await apiFetch<LookupPhonesResultDTO>('/api/contacts/lookup-phones', {
        method: 'POST',
        body: JSON.stringify({ phones: rawPhones }),
      });
      setImportResult(res);
      toast.success(
        res.matched.length > 0
          ? `Found ${res.matched.length} contact${res.matched.length === 1 ? '' : 's'} on Relay!`
          : 'No imported contacts are on Relay yet — you can invite them below.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not check contacts.');
    } finally {
      setImportingContacts(false);
    }
  };

  const handleImportDeviceContacts = async () => {
    const nav = navigator as Navigator & { contacts?: ContactsManager };
    if (nav.contacts && typeof nav.contacts.select === 'function') {
      try {
        const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
        const phones = picked.flatMap((c) => c.tel ?? []);
        await lookupBatchPhones(phones);
      } catch {
        // User cancelled contact picker.
      }
      return;
    }
    // Desktop / iOS fallback: import a standard .vcf contacts file.
    vcfInputRef.current?.click();
  };

  const handleVcfChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const phones = parseVcfPhones(text);
    await lookupBatchPhones(phones);
  };

  const buildInviteText = (phone: string, inviteUrl: string) =>
    `Hey! Add me on Relay (${phone}) — let's chat and call in HD: ${inviteUrl}`;

  const copyInvite = (url: string) => {
    void navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setCopiedInvite(true);
        toast.success('Invite link copied');
      })
      .catch(() => toast.error('Could not copy invite link'));
  };

  const shareInvite = (phone: string, url: string) => {
    const text = buildInviteText(phone, url);
    if (typeof navigator !== 'undefined' && navigator.share) {
      void navigator.share({ title: 'Join me on Relay', text, url }).catch(() => undefined);
    } else {
      copyInvite(url);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>New chat</DialogTitle>
          <DialogDescription>
            Add a friend by phone number, import contacts, or search by name / email.
          </DialogDescription>
        </DialogHeader>

        {isDemo ? (
          <p className="rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Demo accounts keep real users hidden. Sign up with your phone number to add friends or
            send invite links.
          </p>
        ) : null}

        <div
          role="tablist"
          aria-label="Find contact method"
          className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'phone'}
            onClick={() => setTab('phone')}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors',
              tab === 'phone'
                ? 'bg-background text-primary shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Phone className="size-3.5" aria-hidden="true" />
            Phone number
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'search'}
            onClick={() => setTab('search')}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors',
              tab === 'search'
                ? 'bg-background text-primary shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Search className="size-3.5" aria-hidden="true" />
            Name / Email
          </button>
        </div>

        {tab === 'phone' ? (
          <div className="relay-scroll max-h-[60dvh] space-y-4 overflow-y-auto pr-0.5">
            <form onSubmit={(e) => void handlePhoneLookup(e)} className="space-y-2.5">
              <div className="flex items-stretch overflow-hidden rounded-xl border border-input bg-card focus-within:ring-2 focus-within:ring-ring">
                <select
                  aria-label="Country code"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="border-r border-border bg-muted/60 px-2 text-xs font-medium text-foreground focus:outline-none"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  inputMode="tel"
                  placeholder="Enter friend's phone number"
                  aria-label="Friend phone number"
                  value={phoneInput}
                  disabled={isDemo}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setPhoneError(null);
                  }}
                  className="h-10 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50"
                />
              </div>

              <Input
                value={friendName}
                disabled={isDemo}
                onChange={(e) => setFriendName(e.target.value)}
                placeholder="Friend's name (optional — saved if inviting)"
                className="h-9 rounded-xl text-xs"
              />

              {phoneError ? <p className="text-xs text-danger">{phoneError}</p> : null}

              <Button
                type="submit"
                disabled={isDemo || checkingPhone || !phoneInput.trim()}
                className="w-full rounded-xl bg-[#075E54] text-white hover:bg-[#054c44] dark:bg-[#179c67] dark:text-[#041913]"
              >
                {checkingPhone ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Checking Relay…
                  </>
                ) : (
                  <>
                    <UserPlus className="size-4" aria-hidden="true" />
                    Find &amp; Add Contact
                  </>
                )}
              </Button>
            </form>

            {/* Result: Case 1 — already on Relay */}
            {phoneResult && phoneResult.exists ? (
              <div className="space-y-2.5 rounded-2xl border border-[#25D366]/40 bg-accent p-3.5">
                <p className="text-xs font-semibold text-primary">
                  {phoneResult.alreadyContact ? 'Already in your contacts' : 'Found & added on Relay!'}
                </p>
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ChatAvatar
                      name={phoneResult.user.name}
                      seed={phoneResult.user.id}
                      avatarUrl={phoneResult.user.avatarUrl}
                      online={Boolean(phoneResult.user.online)}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {phoneResult.user.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {phoneResult.user.phone || phoneResult.user.email}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    disabled={Boolean(pendingUserId)}
                    onClick={() => void handleSelectUser(phoneResult.user)}
                    className="rounded-full bg-[#075E54] text-white hover:bg-[#054c44]"
                  >
                    <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                    Chat
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Result: Case 2 — NOT on Relay yet -> Invite Flow */}
            {phoneResult && !phoneResult.exists ? (
              <div className="space-y-3 rounded-2xl border border-border bg-muted/40 p-3.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">Not on Relay yet</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    <strong>{phoneResult.phone}</strong> doesn&apos;t have a Relay account yet. We
                    saved a pending invite — once they sign up with this number, you&apos;ll connect
                    automatically.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyInvite(phoneResult.invite.inviteUrl)}
                    className="rounded-xl text-xs"
                  >
                    {copiedInvite ? (
                      <Check className="size-3.5 text-primary" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    {copiedInvite ? 'Copied!' : 'Copy link'}
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => shareInvite(phoneResult.phone, phoneResult.invite.inviteUrl)}
                    className="rounded-xl bg-[#25D366] text-[#05362e] hover:bg-[#1ebc5a] text-xs font-semibold"
                  >
                    <Share2 className="size-3.5" aria-hidden="true" />
                    Share invite
                  </Button>

                  <a
                    href={`sms:${encodeURIComponent(phoneResult.phone)}?body=${encodeURIComponent(buildInviteText(phoneResult.phone, phoneResult.invite.inviteUrl))}`}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    Send SMS
                  </a>

                  <a
                    href={`https://wa.me/${phoneResult.phone.replace(/\D/g, '')}?text=${encodeURIComponent(buildInviteText(phoneResult.phone, phoneResult.invite.inviteUrl))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    WhatsApp
                  </a>
                </div>
              </div>
            ) : null}

            {/* System Phone Contacts Import */}
            <div className="space-y-2 border-t border-border/70 pt-3">
              <input
                ref={vcfInputRef}
                type="file"
                accept=".vcf,text/vcard"
                className="hidden"
                onChange={(e) => void handleVcfChange(e)}
              />
              <Button
                type="button"
                variant="outline"
                disabled={isDemo || importingContacts}
                onClick={() => void handleImportDeviceContacts()}
                className="w-full rounded-xl text-xs"
              >
                {importingContacts ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Users className="size-3.5 text-primary" aria-hidden="true" />
                )}
                Import from phone contacts
                <Upload className="size-3 text-muted-foreground" aria-hidden="true" />
              </Button>
              <p className="text-center text-[11px] text-muted-foreground">
                Uses Android Chrome Contact Picker, or choose a `.vcf` file on desktop/iOS.
              </p>

              {importResult ? (
                <div className="space-y-2 rounded-xl border border-border bg-card p-3 text-xs">
                  <p className="font-semibold text-foreground">
                    {importResult.matched.length} on Relay · {importResult.unmatchedPhones.length}{' '}
                    not joined yet
                  </p>
                  {importResult.matched.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => void handleSelectUser(u)}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-accent"
                    >
                      <span className="font-medium text-foreground">
                        {u.name} ({u.phone})
                      </span>
                      <span className="font-semibold text-primary">Chat</span>
                    </button>
                  ))}
                  {importResult.unmatchedPhones.length > 0 ? (
                    <div className="space-y-1 border-t border-border/60 pt-2">
                      {importResult.unmatchedPhones.slice(0, 5).map((p) => (
                        <div key={p} className="flex items-center justify-between">
                          <span className="tabular-nums text-muted-foreground">{p}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setPhoneInput(p);
                              setPhoneResult(null);
                            }}
                            className="font-semibold text-primary hover:underline"
                          >
                            Invite
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Saved Contacts from previous chats & phone additions */}
            {savedContacts.length > 0 ? (
              <div className="space-y-1.5 border-t border-border/70 pt-3">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase">
                  Saved contacts ({savedContacts.length})
                </p>
                <ul className="space-y-1">
                  {savedContacts.slice(0, 12).map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        disabled={Boolean(pendingUserId)}
                        onClick={() => void handleSelectUser(c)}
                        className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-border/60 bg-card px-2.5 py-2 text-left transition-colors hover:bg-accent/60"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <ChatAvatar
                            name={c.name}
                            seed={c.id}
                            avatarUrl={c.avatarUrl}
                            online={Boolean(c.online)}
                            size="sm"
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-foreground">
                              {c.name}
                            </span>
                            <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                              {c.phone || c.email}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-primary">Chat</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Pending invites list */}
            {pendingInvites.length > 0 ? (
              <div className="space-y-1.5 border-t border-border/70 pt-3">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase">
                  Invited contacts
                </p>
                <ul className="space-y-1">
                  {pendingInvites.slice(0, 6).map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between rounded-xl border border-border/60 bg-card px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {inv.displayName || inv.phone}
                        </p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          {inv.phone} · {inv.status === 'accepted' ? 'Joined!' : 'Pending'}
                        </p>
                      </div>
                      {inv.status === 'pending' ? (
                        <button
                          type="button"
                          onClick={() => copyInvite(inv.inviteUrl)}
                          className="shrink-0 font-semibold text-primary hover:underline"
                        >
                          Copy link
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, @username, email, or phone…"
                aria-label="Search people"
                autoFocus
                className="rounded-xl pl-9 text-base sm:text-sm"
              />
            </div>

            <div className="relay-scroll max-h-64 min-h-24 overflow-y-auto -mx-1 px-1">
              {!query.trim() ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Type a name, @handle, email, or phone digits.
                </p>
              ) : isSearching ? (
                <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                  <span>Searching…</span>
                </div>
              ) : error ? (
                <p className="py-6 text-center text-sm text-danger">{error}</p>
              ) : results.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No matching users found. Try the Phone number tab to invite them!
                </p>
              ) : (
                <ul className="space-y-1">
                  {results.map((person) => {
                    const busy = pendingUserId === person.id;
                    return (
                      <li key={person.id}>
                        <button
                          type="button"
                          disabled={Boolean(pendingUserId)}
                          onClick={() => void handleSelectUser(person)}
                          className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:opacity-60"
                        >
                          <ChatAvatar
                            name={person.name}
                            seed={person.id}
                            avatarUrl={person.avatarUrl}
                            online={Boolean(person.online)}
                            size="md"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">
                              {person.name}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {person.phone || person.email}
                            </span>
                          </span>
                          {busy ? (
                            <Loader2
                              className="size-4 shrink-0 animate-spin text-primary"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
