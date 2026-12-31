'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getChatLockConfig,
  setupChatLockPin,
  useChatLockStore,
  verifyBiometricUnlock,
  verifyChatLockPin,
} from '@/lib/chatLock';

interface ChatLockGateProps {
  userId: string;
  conversationId: string;
  conversationTitle: string;
}

export function ChatLockGate({ userId, conversationId, conversationTitle }: ChatLockGateProps) {
  const unlockConversation = useChatLockStore((s) => s.unlockConversation);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hasPin, setHasPin] = useState(true);
  const [hasBio, setHasBio] = useState(false);

  useEffect(() => {
    const cfg = getChatLockConfig(userId);
    setHasPin(Boolean(cfg));
    setHasBio(Boolean(cfg?.webauthnCredentialId));
  }, [userId]);

  const handleBiometric = async () => {
    setBusy(true);
    setError('');
    try {
      const ok = await verifyBiometricUnlock(userId);
      if (ok) {
        unlockConversation(conversationId);
        toast.success('Chat unlocked');
      } else {
        setError('Biometric verification did not succeed');
      }
    } catch {
      setError('Biometric unlock cancelled or unavailable — use your PIN');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4,6}$/.test(pin)) {
      setError('Enter a 4 to 6 digit numeric PIN');
      return;
    }
    setBusy(true);
    try {
      if (!hasPin) {
        if (pin !== confirmPin) {
          setError('PINs do not match');
          return;
        }
        await setupChatLockPin(userId, pin);
        setHasPin(true);
        unlockConversation(conversationId);
        toast.success('Chat lock PIN created');
      } else {
        const lockKey = `relay_chat_lock_attempts:${userId}`;
        const rawAttempt =
          typeof window !== 'undefined' ? window.sessionStorage.getItem(lockKey) : null;
        let fails = 0;
        let lockUntil = 0;
        try {
          if (rawAttempt) {
            const parsed = JSON.parse(rawAttempt) as { fails?: number; lockUntil?: number };
            fails = Number(parsed.fails) || 0;
            lockUntil = Number(parsed.lockUntil) || 0;
          }
        } catch {
          fails = 0;
          lockUntil = 0;
        }
        if (lockUntil > Date.now()) {
          const secs = Math.ceil((lockUntil - Date.now()) / 1000);
          setError(`Too many wrong PIN attempts. Wait ${secs}s and try again.`);
          return;
        }
        const ok = await verifyChatLockPin(userId, pin);
        if (!ok) {
          const nextFails = fails + 1;
          const nextLockUntil = nextFails >= 5 ? Date.now() + 30_000 : 0;
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(
              lockKey,
              JSON.stringify({ fails: nextFails >= 5 ? 0 : nextFails, lockUntil: nextLockUntil }),
            );
          }
          setError(
            nextLockUntil > 0
              ? 'Too many wrong PIN attempts. Locked for 30 seconds.'
              : 'Incorrect PIN',
          );
          return;
        }
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(lockKey);
        }
        unlockConversation(conversationId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify PIN');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center bg-background px-6 py-12">
      <Link
        href="/chat"
        aria-label="Back to chats"
        className="absolute top-4 left-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs hover:bg-accent"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        Back
      </Link>
      <div className="w-full max-w-xs space-y-5 rounded-3xl border border-border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[#E8F5EC] text-[#075E54] dark:bg-[#14332a] dark:text-[#25D366]">
          <Lock className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-bold text-foreground">
            {hasPin ? 'Chat Locked' : 'Set Chat Lock PIN'}
          </h2>
          <p className="text-xs text-muted-foreground">
            {hasPin
              ? `Unlock "${conversationTitle}" to view messages.`
              : 'Create a 4–6 digit PIN for your locked chats on this device.'}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-left">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder={hasPin ? 'Enter PIN' : 'New PIN (4–6 digits)'}
            aria-label={hasPin ? 'Chat lock PIN' : 'New chat lock PIN'}
            autoFocus
            className="text-center tracking-[0.35em]"
          />
          {!hasPin ? (
            <Input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Confirm PIN"
              aria-label="Confirm chat lock PIN"
              className="text-center tracking-[0.35em]"
            />
          ) : null}
          {error ? <p className="text-center text-xs text-danger">{error}</p> : null}
          <Button type="submit" disabled={busy} className="w-full">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {hasPin ? 'Unlock' : 'Save PIN & Unlock'}
          </Button>
        </form>

        {hasPin && hasBio ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void handleBiometric()}
            className="w-full"
          >
            <Fingerprint className="size-4 text-primary" aria-hidden="true" />
            Unlock with Biometrics
          </Button>
        ) : null}
      </div>
    </div>
  );
}
