'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ConversationDTO } from '@chat/shared';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Mic,
  MicOff,
  Nfc,
  QrCode,
  Radio,
  Send,
  Volume2,
  WifiOff,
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
import { startAcousticListener, transmitAcousticPayload } from '@/lib/acousticModem';
import { apiFetch } from '@/lib/api';
import { OfflineP2pSession, type OfflinePeerMessage } from '@/lib/offlineP2p';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';

type DropTab = 'sound' | 'p2p' | 'nfc';

interface NdefReaderLike {
  scan(): Promise<void>;
  write(msg: string | { records: Array<{ recordType: string; data: string }> }): Promise<void>;
  onreading: ((ev: { message?: { records?: Array<{ data?: DataView }> } }) => void) | null;
}

export function NearbyDropDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const user = useAuth((s) => s.user);
  const router = useRouter();
  const [tab, setTab] = useState<DropTab>('sound');

  // Sound-Wave state
  const [soundText, setSoundText] = useState('');
  const [sendingSound, setSendingSound] = useState(false);
  const [listening, setListening] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [receivedSound, setReceivedSound] = useState<string | null>(null);
  const stopListenerRef = useRef<(() => void) | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  // Offline P2P state
  const p2pRef = useRef<OfflineP2pSession | null>(null);
  const [p2pState, setP2pState] = useState<'idle' | 'waiting' | 'connected' | 'closed'>('idle');
  const [offerCode, setOfferCode] = useState('');
  const [offerQr, setOfferQr] = useState<string | null>(null);
  const [remoteCodeInput, setRemoteCodeInput] = useState('');
  const [answerCode, setAnswerCode] = useState('');
  const [answerQr, setAnswerQr] = useState<string | null>(null);
  const [p2pMessages, setP2pMessages] = useState<OfflinePeerMessage[]>([]);
  const [p2pDraft, setP2pDraft] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // NFC state
  const [nfcSupported, setNfcSupported] = useState(false);
  const [nfcStatus, setNfcStatus] = useState('');
  const [nfcReadText, setNfcReadText] = useState<string | null>(null);

  // Truncate contact payload safely by UTF-8 byte length so non-ASCII names never exceed 96 bytes.
  const rawContactId = user ? user.phone || user.username || user.id : '';
  const contactPayload = (() => {
    if (!user || !rawContactId) return '';
    const prefix = `relay:c:${rawContactId}:`;
    const enc = new TextEncoder();
    const remaining = Math.max(0, 92 - enc.encode(prefix).length);
    let name = '';
    for (const ch of user.name) {
      if (enc.encode(name + ch).length > remaining) break;
      name += ch;
    }
    return `${prefix}${name}`;
  })();

  useEffect(() => {
    setNfcSupported(typeof window !== 'undefined' && 'NDEFReader' in window);
  }, []);

  useEffect(() => {
    if (!open) {
      stopListenerRef.current?.();
      stopListenerRef.current = null;
      setListening(false);
      p2pRef.current?.close();
      p2pRef.current = null;
    }
  }, [open]);

  const handleCopy = (label: string, val: string) => {
    void navigator.clipboard
      ?.writeText(val)
      .then(() => {
        setCopiedKey(label);
        window.setTimeout(() => setCopiedKey(null), 1500);
        toast.success('Copied');
      })
      .catch(() => toast.error('Could not copy'));
  };

  const handleSoundSend = async (payload: string) => {
    if (!payload.trim()) return;
    setSendingSound(true);
    try {
      await transmitAcousticPayload(payload.trim());
      toast.success('Played acoustic drop');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not transmit sound');
    } finally {
      setSendingSound(false);
    }
  };

  const handleToggleListen = async () => {
    if (listening) {
      stopListenerRef.current?.();
      stopListenerRef.current = null;
      setListening(false);
      setMicLevel(0);
      return;
    }
    try {
      const stop = await startAcousticListener(
        (decoded) => {
          setReceivedSound(decoded);
          toast.success('Received sound-wave drop!');
        },
        (lvl) => setMicLevel(lvl),
      );
      if (!openRef.current) {
        stop();
        return;
      }
      stopListenerRef.current = stop;
      setListening(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Microphone access denied');
    }
  };

  const handleConnectReceivedContact = async (payload: string) => {
    if (!payload.startsWith('relay:c:')) return;
    const parts = payload.split(':');
    const identifier = parts[2] ?? '';
    if (!identifier) return;
    try {
      if (/^[a-fA-F0-9]{24}$/.test(identifier)) {
        const conv = await apiFetch<ConversationDTO>('/api/conversations/direct', {
          method: 'POST',
          body: JSON.stringify({ userId: identifier }),
        });
        onOpenChange(false);
        router.push(`/chat/${conv.id}`);
        return;
      }
      if (identifier.startsWith('+') || /^\d{10,}$/.test(identifier)) {
        const res = await apiFetch<{ exists: boolean; user?: { id: string } }>(
          '/api/contacts/by-phone',
          { method: 'POST', body: JSON.stringify({ phone: identifier }) },
        );
        if (res.exists && res.user) {
          const conv = await apiFetch<ConversationDTO>('/api/conversations/direct', {
            method: 'POST',
            body: JSON.stringify({ userId: res.user.id }),
          });
          onOpenChange(false);
          router.push(`/chat/${conv.id}`);
          return;
        }
        toast.info(`Not on allgood? yet (${identifier}). Share an invite link from New Chat.`);
      } else {
        const matches = await apiFetch<Array<{ id: string }>>(
          `/api/users/search?q=${encodeURIComponent(identifier)}`,
        );
        if (matches[0]) {
          const conv = await apiFetch<ConversationDTO>('/api/conversations/direct', {
            method: 'POST',
            body: JSON.stringify({ userId: matches[0].id }),
          });
          onOpenChange(false);
          router.push(`/chat/${conv.id}`);
          return;
        }
        toast.error('Contact not found');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add contact');
    }
  };

  const createSession = () => {
    p2pRef.current?.close();
    const session = new OfflineP2pSession({
      onState: setP2pState,
      onMessage: (text) => {
        setP2pMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), from: 'peer', text, createdAt: new Date().toISOString() },
        ]);
      },
    });
    p2pRef.current = session;
    return session;
  };

  const handleHostOffer = async () => {
    try {
      const session = createSession();
      const code = await session.createHostOffer();
      setOfferCode(code);
      setAnswerCode('');
      setAnswerQr(null);
      const qr = await QRCode.toDataURL(code, { margin: 1, width: 220 }).catch(() => null);
      setOfferQr(qr);
      toast.success('Offline offer ready — let your friend paste or scan it');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create offline room');
    }
  };

  const handleAcceptOffer = async () => {
    if (!remoteCodeInput.trim()) return;
    try {
      const session = createSession();
      const ans = await session.acceptPeerOffer(remoteCodeInput.trim());
      setAnswerCode(ans);
      const qr = await QRCode.toDataURL(ans, { margin: 1, width: 220 }).catch(() => null);
      setAnswerQr(qr);
      toast.success('Send this Answer code back to Host');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid offer code');
    }
  };

  const handleFinalizeHost = async () => {
    if (!p2pRef.current || !remoteCodeInput.trim()) return;
    try {
      await p2pRef.current.finalizeHostWithAnswer(remoteCodeInput.trim());
      toast.success('Connecting offline P2P…');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid answer code');
    }
  };

  const handleSendP2p = () => {
    const trimmed = p2pDraft.trim();
    if (!trimmed || !p2pRef.current) return;
    if (p2pRef.current.sendText(trimmed)) {
      setP2pMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), from: 'me', text: trimmed, createdAt: new Date().toISOString() },
      ]);
      setP2pDraft('');
    }
  };

  const handleNfcWrite = async () => {
    const Ndef = (window as unknown as { NDEFReader?: new () => NdefReaderLike }).NDEFReader;
    if (!Ndef) return;
    try {
      const ndef = new Ndef();
      setNfcStatus('Hold a physical NFC tag near the back of your phone…');
      await ndef.write(contactPayload);
      setNfcStatus('Written contact card to NFC tag!');
      toast.success('Contact written to NFC tag');
    } catch (err) {
      setNfcStatus(err instanceof Error ? err.message : 'NFC write failed');
    }
  };

  const handleNfcScan = async () => {
    const Ndef = (window as unknown as { NDEFReader?: new () => NdefReaderLike }).NDEFReader;
    if (!Ndef) return;
    try {
      const ndef = new Ndef();
      setNfcStatus('Scanning… tap a physical NFC tag.');
      await ndef.scan();
      ndef.onreading = (ev) => {
        const rec = ev.message?.records?.[0];
        if (rec?.data) {
          const text = new TextDecoder().decode(rec.data);
          setNfcReadText(text);
          setNfcStatus('Tag read successfully!');
        }
      };
    } catch (err) {
      setNfcStatus(err instanceof Error ? err.message : 'NFC scan failed');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Radio className="size-4 text-[#075E54] dark:text-[#25D366]" aria-hidden="true" />
            Nearby Drop (Offline Share)
          </DialogTitle>
          <DialogDescription>
            Share contacts or chat nearby with zero internet — works on every phone.
          </DialogDescription>
        </DialogHeader>

        <div role="tablist" aria-label="Nearby share methods" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
          {([
            { id: 'sound', label: 'Sound-Wave', icon: Volume2 },
            { id: 'p2p', label: 'Offline P2P', icon: WifiOff },
            { id: 'nfc', label: 'NFC Tag', icon: Nfc },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                'flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors',
                tab === id
                  ? 'bg-card text-[#075E54] shadow-2xs dark:text-[#25D366]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {tab === 'sound' ? (
          <div className="space-y-3 pt-1 text-xs">
            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <p className="font-semibold text-foreground">Speaker-to-Mic Drop (No NFC / No Internet)</p>
              <p className="mt-0.5 text-muted-foreground">
                Sends short contact IDs or notes via digital audio chimes between any Android and iPhone — works even on Motorola Edge 60 Fusion India (no NFC needed).
              </p>
            </div>

            {contactPayload ? (
              <Button
                type="button"
                className="w-full"
                disabled={sendingSound}
                onClick={() => void handleSoundSend(contactPayload)}
              >
                <Volume2 className="size-4" aria-hidden="true" />
                {sendingSound ? 'Transmitting tones…' : 'Broadcast My allgood? Contact'}
              </Button>
            ) : null}

            <div className="flex gap-2">
              <Input
                value={soundText}
                onChange={(e) => setSoundText(e.target.value)}
                maxLength={80}
                placeholder="Or send a short offline note (≤80 chars)"
                aria-label="Sound-wave short note"
              />
              <Button
                type="button"
                variant="outline"
                disabled={sendingSound || !soundText.trim()}
                onClick={() => void handleSoundSend(soundText)}
              >
                Send
              </Button>
            </div>

            <div className="space-y-2 rounded-xl border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">Listen with microphone</span>
                <Button
                  type="button"
                  size="sm"
                  variant={listening ? 'destructive' : 'outline'}
                  onClick={() => void handleToggleListen()}
                >
                  {listening ? (
                    <>
                      <MicOff className="size-3.5" aria-hidden="true" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Mic className="size-3.5" aria-hidden="true" />
                      Listen
                    </>
                  )}
                </Button>
              </div>
              {listening ? (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-[#25D366] transition-all duration-75"
                    style={{ width: `${Math.round(micLevel * 100)}%` }}
                  />
                </div>
              ) : null}
              {receivedSound ? (
                <div className="space-y-2 rounded-lg bg-[#E8F5EC] p-2.5 text-[#075E54] dark:bg-[#14332a] dark:text-[#25D366]">
                  <p className="font-semibold">Received:</p>
                  <p className="break-all font-mono text-[11px]">{receivedSound}</p>
                  {receivedSound.startsWith('relay:c:') ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleConnectReceivedContact(receivedSound)}
                    >
                      Add &amp; Open Chat
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === 'p2p' ? (
          <div className="space-y-3 pt-1 text-xs">
            <div className="rounded-xl border border-border bg-muted/40 p-2.5 text-muted-foreground">
              Connect two phones on the <strong className="text-foreground">same Wi-Fi or hotspot</strong> with mobile data off — direct WebRTC DataChannel, zero server used.
            </div>

            {p2pState === 'connected' ? (
              <div className="space-y-2">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F5EC] px-2.5 py-1 font-semibold text-[#075E54] dark:bg-[#14332a] dark:text-[#25D366]">
                  <Check className="size-3.5" aria-hidden="true" />
                  Connected offline P2P
                </p>
                <div className="relay-scroll max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2.5">
                  {p2pMessages.length === 0 ? (
                    <p className="text-center text-muted-foreground">Say hi — zero internet used!</p>
                  ) : (
                    p2pMessages.map((m) => (
                      <div
                        key={m.id}
                        className={cn(
                          'max-w-[85%] rounded-xl px-2.5 py-1.5',
                          m.from === 'me'
                            ? 'ml-auto bg-[#DCF8C6] text-[#111b21]'
                            : 'bg-card text-foreground border border-border',
                        )}
                      >
                        {m.text}
                      </div>
                    ))
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    value={p2pDraft}
                    onChange={(e) => setP2pDraft(e.target.value)}
                    placeholder="Offline message…"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSendP2p();
                    }}
                  />
                  <Button type="button" size="icon" onClick={handleSendP2p} aria-label="Send offline message">
                    <Send className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <Button type="button" className="w-full" onClick={() => void handleHostOffer()}>
                  <QrCode className="size-4" aria-hidden="true" />
                  1. Create Offline Offer (Host)
                </Button>

                {offerCode ? (
                  <div className="space-y-2 rounded-xl border border-border p-2.5 text-center">
                    {offerQr ? (
                      <img src={offerQr} alt="Offline P2P Offer QR" className="mx-auto size-36 rounded-lg bg-white p-1" />
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        Offer code is too long for a QR image — tap Copy Offer Code and share it directly.
                      </p>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopy('offer', offerCode)}
                    >
                      {copiedKey === 'offer' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      Copy Offer Code
                    </Button>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Input
                    value={remoteCodeInput}
                    onChange={(e) => setRemoteCodeInput(e.target.value)}
                    placeholder="Paste friend's Offer or Answer code"
                    aria-label="Peer P2P handshake code"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => void handleAcceptOffer()}>
                      Join with Offer
                    </Button>
                    <Button type="button" size="sm" disabled={!offerCode} onClick={() => void handleFinalizeHost()}>
                      Connect with Answer
                    </Button>
                  </div>
                </div>

                {answerCode ? (
                  <div className="space-y-2 rounded-xl border border-border p-2.5 text-center">
                    {answerQr ? (
                      <img src={answerQr} alt="Offline P2P Answer QR" className="mx-auto size-36 rounded-lg bg-white p-1" />
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        Answer code is too long for a QR image — tap Copy Answer Code and send it back to Host.
                      </p>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopy('answer', answerCode)}
                    >
                      {copiedKey === 'answer' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      Copy Answer Code
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'nfc' ? (
          <div className="space-y-3 pt-1 text-xs">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-foreground">
              <p className="font-semibold">Honest Hardware &amp; Browser Note</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                Chrome&apos;s Web NFC API only reads and writes <strong className="text-foreground">physical NFC tags/stickers</strong> (Android removed phone-to-phone tapping in Android 10, and iPhone Safari has no Web NFC). The <strong className="text-foreground">Motorola Edge 60 Fusion (India variant)</strong> omits NFC hardware — use <strong className="text-foreground">Sound-Wave</strong> or <strong className="text-foreground">Offline P2P</strong> on every phone.
              </p>
            </div>

            {nfcSupported ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" onClick={() => void handleNfcWrite()}>
                    <Nfc className="size-4" aria-hidden="true" />
                    Write Tag
                  </Button>
                  <Button type="button" variant="outline" onClick={() => void handleNfcScan()}>
                    Scan Tag
                  </Button>
                </div>
                {nfcStatus ? <p className="text-muted-foreground">{nfcStatus}</p> : null}
                {nfcReadText ? (
                  <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-2.5">
                    <p className="font-mono break-all text-[11px]">{nfcReadText}</p>
                    {nfcReadText.startsWith('relay:c:') ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleConnectReceivedContact(nfcReadText)}
                      >
                        Add Contact
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-center text-muted-foreground">
                Web NFC is not supported on this device/browser. Switch to{' '}
                <button
                  type="button"
                  className="font-semibold text-primary underline"
                  onClick={() => setTab('sound')}
                >
                  Sound-Wave Drop
                </button>{' '}
                or{' '}
                <button
                  type="button"
                  className="font-semibold text-primary underline"
                  onClick={() => setTab('p2p')}
                >
                  Offline P2P
                </button>
                .
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
