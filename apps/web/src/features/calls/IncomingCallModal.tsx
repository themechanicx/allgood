'use client';

import { Phone, PhoneOff, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChatAvatar } from '@/features/chat/ChatAvatar';
import { useCallStore } from './useCallStore';
import { callManager } from './webrtc';

export function IncomingCallModal() {
  const incomingCall = useCallStore((s) => s.incomingCall);
  const activeCall = useCallStore((s) => s.activeCall);

  if (!incomingCall || activeCall) return null;

  const caller =
    incomingCall.participants.find((p) => p.userId === incomingCall.initiatorId) ??
    incomingCall.participants[0];

  return (
    <div
      role="alertdialog"
      aria-label="Incoming call"
      className="fixed top-4 right-4 z-50 w-[min(92vw,340px)] rounded-2xl border border-border bg-card p-4 shadow-2xl"
    >
      <div className="flex items-center gap-3">
        <ChatAvatar
          name={caller?.name ?? 'Relay User'}
          seed={caller?.userId ?? incomingCall.callId}
          avatarUrl={caller?.avatarUrl}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {caller?.name ?? 'Incoming call'}
          </p>
          <p className="flex items-center gap-1 text-xs text-primary">
            {incomingCall.kind === 'video' ? (
              <Video className="size-3.5" aria-hidden="true" />
            ) : (
              <Phone className="size-3.5" aria-hidden="true" />
            )}
            Incoming {incomingCall.kind} call…
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => callManager.rejectCall(incomingCall.callId)}
        >
          <PhoneOff className="size-4" aria-hidden="true" />
          Decline
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => void callManager.acceptCall(incomingCall)}
        >
          {incomingCall.kind === 'video' ? (
            <Video className="size-4" aria-hidden="true" />
          ) : (
            <Phone className="size-4" aria-hidden="true" />
          )}
          Accept
        </Button>
      </div>
    </div>
  );
}
