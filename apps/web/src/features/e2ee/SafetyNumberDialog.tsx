'use client';

import { useEffect, useState } from 'react';
import { computeSafetyNumber, type DeviceKeyDTO } from '@chat/shared';
import { ShieldCheck } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api';
import { getOrCreateIdentity } from './e2eeStore';

interface SafetyNumberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meId: string;
  peerId: string;
  peerName: string;
}

export function SafetyNumberDialog({
  open,
  onOpenChange,
  meId,
  peerId,
  peerName,
}: SafetyNumberDialogProps) {
  const [safetyNumber, setSafetyNumber] = useState<string | null>(null);
  const [myFp, setMyFp] = useState<string | null>(null);
  const [peerFp, setPeerFp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !meId || !peerId) return;
    setError(null);
    setSafetyNumber(null);
    void (async () => {
      try {
        const [me, peerKeys] = await Promise.all([
          getOrCreateIdentity(meId),
          apiFetch<DeviceKeyDTO[]>(`/api/keys/users/${encodeURIComponent(peerId)}`),
        ]);
        setMyFp(me.fingerprint);
        if (!peerKeys[0]) {
          setError(`${peerName} has not registered an encryption device key yet.`);
          return;
        }
        setPeerFp(peerKeys[0].fingerprint);
        const sn = await computeSafetyNumber(me.publicKeyJwk, peerKeys[0].publicKeyJwk);
        setSafetyNumber(sn);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not compute safety number');
      }
    })();
  }, [open, meId, peerId, peerName]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-emerald-500" aria-hidden="true" />
            End-to-end encrypted
          </DialogTitle>
          <DialogDescription>
            Messages in this Secret Chat use ECDH P-256 + HKDF-SHA256 + AES-256-GCM. allgood? stores
            only ciphertext. Compare this safety number with {peerName} to verify your keys.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            {error}
          </p>
        ) : safetyNumber ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center font-mono text-base font-semibold tracking-wider text-foreground tabular-nums">
              {safetyNumber}
            </div>
            <div className="space-y-1 text-[11px] text-muted-foreground">
              <p className="truncate font-mono">You: {myFp?.slice(0, 32)}…</p>
              <p className="truncate font-mono">
                {peerName}: {peerFp?.slice(0, 32)}…
              </p>
            </div>
          </div>
        ) : (
          <p className="py-4 text-center text-xs text-muted-foreground">Computing safety number…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
