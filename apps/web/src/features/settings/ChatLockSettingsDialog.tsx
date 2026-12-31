'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Fingerprint, Lock, ShieldCheck, Trash2 } from 'lucide-react';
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
import {
  clearChatLockConfig,
  disableBiometricUnlock,
  getChatLockConfig,
  isPlatformBiometricAvailable,
  registerBiometricUnlock,
  setupChatLockPin,
  verifyChatLockPin,
} from '@/lib/chatLock';

interface ChatLockSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  userName: string;
}

export function ChatLockSettingsDialog({
  open,
  onOpenChange,
  userId,
  userName,
}: ChatLockSettingsDialogProps) {
  const [currentPin, setCurrentPin] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [hasPin, setHasPin] = useState(false);
  const [hasBio, setHasBio] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const cfg = getChatLockConfig(userId);
    setHasPin(Boolean(cfg));
    setHasBio(Boolean(cfg?.webauthnCredentialId));
    setCurrentPin('');
    setPin('');
    setConfirmPin('');
    void isPlatformBiometricAvailable().then(setBioSupported);
  }, [open, userId]);

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) {
      toast.error('PIN must be 4 to 6 digits');
      return;
    }
    if (pin !== confirmPin) {
      toast.error('PINs do not match');
      return;
    }
    setBusy(true);
    try {
      if (hasPin) {
        const ok = await verifyChatLockPin(userId, currentPin);
        if (!ok) {
          toast.error('Incorrect current PIN');
          return;
        }
      }
      await setupChatLockPin(userId, pin);
      setHasPin(true);
      setCurrentPin('');
      setPin('');
      setConfirmPin('');
      toast.success('Chat Lock PIN saved on this device');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save PIN');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBio = async () => {
    setBusy(true);
    try {
      if (hasBio) {
        await disableBiometricUnlock(userId);
        setHasBio(false);
        toast.success('Biometric unlock disabled');
      } else {
        const ok = await registerBiometricUnlock(userId, userName);
        if (ok) {
          setHasBio(true);
          toast.success('Fingerprint / Face unlock enabled');
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update biometric unlock');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (hasPin) {
      const ok = await verifyChatLockPin(userId, currentPin);
      if (!ok) {
        toast.error('Enter your current PIN first to clear Chat Lock');
        return;
      }
    }
    clearChatLockConfig(userId);
    setHasPin(false);
    setHasBio(false);
    setCurrentPin('');
    toast.success('Local Chat Lock PIN cleared');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="size-4 text-primary" aria-hidden="true" />
            Chat Lock (PIN &amp; Biometrics)
          </DialogTitle>
          <DialogDescription>
            Protect sensitive chats locally with a PBKDF2-hashed PIN and optional device biometrics.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSavePin(e)} className="space-y-3">
          {hasPin ? (
            <Input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Current PIN"
              aria-label="Current chat lock PIN"
            />
          ) : null}
          <Input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder={hasPin ? 'New PIN (4–6 digits)' : 'Create PIN (4–6 digits)'}
            aria-label="Chat lock PIN"
          />
          <Input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
            placeholder="Confirm PIN"
            aria-label="Confirm PIN"
          />
          <Button type="submit" disabled={busy} className="w-full">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {hasPin ? 'Update PIN' : 'Enable Chat Lock PIN'}
          </Button>
        </form>

        {hasPin && bioSupported ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void handleToggleBio()}
            className="w-full"
          >
            <Fingerprint className="size-4 text-primary" aria-hidden="true" />
            {hasBio ? 'Disable Biometric Unlock' : 'Enable Fingerprint / Face Unlock'}
          </Button>
        ) : hasPin && !bioSupported ? (
          <p className="text-xs text-muted-foreground">
            Platform biometrics (WebAuthn) are not available in this browser; your PIN is active.
          </p>
        ) : null}

        {hasPin ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => void handleReset()}
            className="w-full text-danger hover:text-danger"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Clear PIN on this device
          </Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
