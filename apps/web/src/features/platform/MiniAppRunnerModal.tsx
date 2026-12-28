'use client';

import type { MiniAppLaunchDTO } from '@chat/shared';
import { ShieldCheck } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function MiniAppRunnerModal({
  launch,
  onClose,
}: {
  launch: MiniAppLaunchDTO | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(launch)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-emerald-500" aria-hidden="true" />
            {launch?.app.name ?? 'Mini App'}
          </DialogTitle>
          <DialogDescription>
            Running inside an isolated iframe sandbox (no cookies, messages, or auth tokens). Launch
            signature expires in 5 min.
          </DialogDescription>
        </DialogHeader>
        {launch ? (
          <iframe
            title={launch.app.name}
            src={launch.launchUrl}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            className="h-[420px] w-full rounded-xl border border-border bg-neutral-950"
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
