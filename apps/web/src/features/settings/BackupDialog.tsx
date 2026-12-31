'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  exportEncryptedJsonBackup,
  importEncryptedJsonBackup,
  type AutoBackupMode,
  type BackupExportDTO,
  type BackupStatusDTO,
  type EncryptedKeyBackup,
  type PublicUser,
  type RestoreBackupResultDTO,
} from '@chat/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  Loader2,
  Lock,
  ShieldAlert,
  Upload,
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
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { CONVERSATIONS_QUERY_KEY } from '../chat/useConversations';

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const [status, setStatus] = useState<BackupStatusDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [autoBackup, setAutoBackup] = useState<AutoBackupMode>('daily');
  const [passphrase, setPassphrase] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiFetch<BackupStatusDTO>('/api/users/me/backup/status')
      .then((res) => {
        setStatus(res);
        setAutoBackup(res.autoBackup);
      })
      .catch(() => toast.error('Could not load backup status'))
      .finally(() => setLoading(false));
  }, [open]);

  const handleCloudBackup = async (nextAuto?: AutoBackupMode) => {
    setBackingUp(true);
    try {
      const res = await apiFetch<BackupStatusDTO>('/api/users/me/backup/cloud', {
        method: 'POST',
        body: JSON.stringify({ autoBackup: nextAuto ?? autoBackup }),
      });
      setStatus(res);
      setAutoBackup(res.autoBackup);
      toast.success('Cloud backup saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Backup failed');
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadBackup = async () => {
    setExporting(true);
    try {
      const exported = await apiFetch<BackupExportDTO>('/api/users/me/backup/export');
      let fileContent: string;
      let fileName: string;
      const cleanPass = passphrase.trim();
      if (cleanPass.length >= 6) {
        const encrypted = await exportEncryptedJsonBackup(exported, cleanPass);
        fileContent = JSON.stringify({ relayEncryptedBackup: true, ...encrypted }, null, 2);
        fileName = `relay-backup-${new Date().toISOString().slice(0, 10)}.enc.json`;
      } else if (cleanPass.length > 0) {
        toast.error('Use at least 6 characters for an encrypted backup passphrase');
        setExporting(false);
        return;
      } else {
        fileContent = JSON.stringify(exported, null, 2);
        fileName = `relay-backup-${new Date().toISOString().slice(0, 10)}.json`;
      }

      const blob = new Blob([fileContent], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      toast.success(cleanPass ? 'Encrypted backup downloaded' : 'Backup downloaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export backup');
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setRestoring(true);
    try {
      const rawText = await file.text();
      let parsed: unknown = JSON.parse(rawText);

      if (
        parsed &&
        typeof parsed === 'object' &&
        'relayEncryptedBackup' in parsed &&
        (parsed as { relayEncryptedBackup?: boolean }).relayEncryptedBackup
      ) {
        if (!passphrase.trim()) {
          toast.error('Enter your backup passphrase first to decrypt this file');
          setRestoring(false);
          return;
        }
        parsed = await importEncryptedJsonBackup<BackupExportDTO>(
          parsed as unknown as EncryptedKeyBackup,
          passphrase.trim(),
        );
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid backup file format');
      }
      const obj = parsed as Partial<BackupExportDTO> & Record<string, unknown>;
      const restoreBody = {
        ...(obj.version !== undefined ? { version: obj.version } : {}),
        ...(obj.profile !== undefined ? { profile: obj.profile } : {}),
        ...(obj.chatFolders !== undefined ? { chatFolders: obj.chatFolders } : {}),
        ...(obj.contacts !== undefined ? { contacts: obj.contacts } : {}),
      };

      const res = await apiFetch<RestoreBackupResultDTO>('/api/users/me/backup/restore', {
        method: 'POST',
        body: JSON.stringify(restoreBody),
      });

      await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY });
      void apiFetch<{ user: PublicUser }>('/api/auth/me')
        .then((meRes) => {
          const auth = useAuth.getState();
          if (meRes.user && auth.accessToken) {
            auth.setSession({ user: meRes.user, accessToken: auth.accessToken, tabScopedDemo: auth.tabScopedDemo });
          }
        })
        .catch(() => undefined);
      toast.success(
        `Restored ${res.restoredContacts} contacts, ${res.restoredInvites} invites, ${res.restoredStarred} starred`,
      );
      const refreshed = await apiFetch<BackupStatusDTO>('/api/users/me/backup/status');
      setStatus(refreshed);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Could not restore backup — check file or passphrase',
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CloudUpload className="size-5 text-primary" aria-hidden="true" />
            Chat Backup &amp; Sync
          </DialogTitle>
          <DialogDescription>
            Keep your chats, saved contacts, invites, and settings safe across sign-outs and devices.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
            <span>Loading backup status…</span>
          </div>
        ) : status ? (
          <div className="space-y-4">
            {/* Live cloud sync banner */}
            {status.isDemo ? (
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>
                  Demo accounts auto-delete after 24 hours. Create a phone or email account to keep
                  all chats and contacts permanently saved in allgood? Cloud.
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#25D366]/40 bg-accent p-3 text-xs text-foreground">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#075E54] dark:text-[#25D366]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#075E54] dark:text-[#25D366]">
                    Permanently synced to allgood? Cloud
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    Signing out and signing back in with the same phone number or email restores all
                    your chats and saved contacts automatically.
                  </p>
                </div>
              </div>
            )}

            {/* Stats grid */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: 'Chats', value: status.counts.conversations },
                { label: 'Messages', value: status.counts.messages },
                { label: 'Contacts', value: status.counts.contacts },
                { label: 'Invites', value: status.counts.pendingInvites },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-xl border border-border/70 bg-muted/40 px-2 py-2 text-center"
                >
                  <p className="text-base font-bold text-foreground tabular-nums">{s.value}</p>
                  <p className="text-[11px] text-muted-foreground">{s.label}</p>
                </div>
              ))}
            </div>

            {/* Cloud snapshot card */}
            <div className="space-y-2.5 rounded-2xl border border-border bg-card p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-foreground">Last Cloud Backup</span>
                <span className="text-muted-foreground tabular-nums">
                  {status.lastBackupAt
                    ? `${new Date(status.lastBackupAt).toLocaleString()} · ${formatBytes(status.sizeBytes)}`
                    : 'Not backed up yet'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label htmlFor="auto-backup-cadence" className="text-xs text-muted-foreground">
                  Auto-backup preference
                </label>
                <select
                  id="auto-backup-cadence"
                  value={autoBackup}
                  onChange={(e) => setAutoBackup(e.target.value as AutoBackupMode)}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="off">Off</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </div>

              <Button
                type="button"
                disabled={backingUp}
                onClick={() => void handleCloudBackup()}
                className="w-full rounded-xl bg-[#075E54] text-white hover:bg-[#054c44] dark:bg-[#179c67] dark:text-[#041913]"
              >
                {backingUp ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Backing up…
                  </>
                ) : (
                  <>
                    <CloudUpload className="size-4" aria-hidden="true" />
                    Back Up Now
                  </>
                )}
              </Button>
            </div>

            {/* Local encrypted export / restore */}
            <div className="space-y-2.5 rounded-2xl border border-border bg-card p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Lock className="size-3.5 text-primary" aria-hidden="true" />
                Local Export &amp; Restore
              </div>
              <Input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Optional passphrase (6+ chars to encrypt AES-256-GCM)"
                className="h-9 rounded-xl text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exporting}
                  onClick={() => void handleDownloadBackup()}
                  className="rounded-xl text-xs"
                >
                  {exporting ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="size-3.5" aria-hidden="true" />
                  )}
                  Download Backup
                </Button>

                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleRestoreFile(e)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={restoring}
                  onClick={() => restoreInputRef.current?.click()}
                  className="rounded-xl text-xs"
                >
                  {restoring ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="size-3.5" aria-hidden="true" />
                  )}
                  Restore File
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
