'use client';

import { useEffect } from 'react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChatAvatar } from '@/features/chat/ChatAvatar';
import { playIncomingRingtone } from './ringtone';
import { useCallStore } from './useCallStore';
import { callManager } from './webrtc';

export function IncomingCallModal() {
  const incomingCall = useCallStore((s) => s.incomingCall);
  const activeCall = useCallStore((s) => s.activeCall);
  const showing = Boolean(incomingCall && !activeCall);

  useEffect(() => {
    if (!showing) return;
    return playIncomingRingtone();
  }, [showing, incomingCall?.callId]);

  if (!incomingCall || activeCall) return null;

  const caller =
    incomingCall.participants.find((p) => p.userId === incomingCall.initiatorId) ??
    incomingCall.participants[0];
  const isGroup = incomingCall.conversationType === 'group';

  return (
    <div
      role="alertdialog"
      aria-label="Incoming call"
      className="fixed top-4 left-1/2 z-50 w-[min(94vw,380px)] -translate-x-1/2 rounded-2xl border border-primary/30 bg-card p-4 shadow-2xl ring-1 ring-primary/15"
    >
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <span
            className="absolute inset-0 animate-ping rounded-full bg-primary/20"
            aria-hidden="true"
          />
          <div className="relative">
            <ChatAvatar
              name={caller?.name ?? 'Relay User'}
              seed={caller?.userId ?? incomingCall.callId}
              avatarUrl={caller?.avatarUrl}
              size="lg"
            />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {caller?.name ?? 'Incoming call'}
          </p>
          <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
            {incomingCall.kind === 'video' ? (
              <Video className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Phone className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              Incoming {incomingCall.kind} call
              {isGroup && incomingCall.conversationName ? ` in ${incomingCall.conversationName}` : '…'}
            </span>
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
          className="bg-emerald-600 text-white hover:bg-emerald-500"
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
