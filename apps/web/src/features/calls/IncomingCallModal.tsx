'use client';

import { useEffect, useState } from 'react';
import { Lock, Phone, PhoneOff, Video } from 'lucide-react';
import { ChatAvatar } from '@/features/chat/ChatAvatar';
import { playIncomingRingtone } from './ringtone';
import { useCallStore } from './useCallStore';
import { callManager } from './webrtc';

const INCOMING_WALLPAPER_STYLE = {
  backgroundImage:
    'radial-gradient(circle at 50% 30%, rgba(37, 211, 102, 0.16), transparent 55%), radial-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 1px)',
  backgroundSize: '100% 100%, 24px 24px',
};

export function IncomingCallModal() {
  const incomingCall = useCallStore((s) => s.incomingCall);
  const activeCall = useCallStore((s) => s.activeCall);
  const showing = Boolean(incomingCall && (!activeCall || incomingCall.callId !== activeCall.callId));
  const isWaiting = Boolean(incomingCall && activeCall && incomingCall.callId !== activeCall.callId);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== 'undefined' && (document.hidden || !document.hasFocus()),
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const syncVisibility = () => {
      setPageHidden(document.hidden || !document.hasFocus());
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('focus', syncVisibility);
    window.addEventListener('blur', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('focus', syncVisibility);
      window.removeEventListener('blur', syncVisibility);
    };
  }, []);

  useEffect(() => {
    if (!showing || isWaiting) return;
    const hasNativePopup =
      typeof window !== 'undefined' &&
      Boolean(
        window.RelayNative?.isNativeApp?.() &&
          (window.RelayNative?.isBackgroundConnected?.() ||
            typeof window.RelayNative?.showIncomingCall === 'function'),
      );
    if (pageHidden && hasNativePopup) return;
    return playIncomingRingtone();
  }, [showing, isWaiting, pageHidden, incomingCall?.callId]);

  if (!incomingCall || !showing) return null;

  const caller =
    incomingCall.participants.find((p) => p.userId === incomingCall.initiatorId) ??
    incomingCall.participants[0];
  const isGroup = incomingCall.conversationType === 'group';
  const callerName = caller?.name ?? 'allgood? User';

  if (isWaiting) {
    return (
      <div
        role="alertdialog"
        aria-label="Call waiting"
        className="fixed top-16 left-1/2 z-[60] flex w-[min(94vw,400px)] -translate-x-1/2 items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#111b21]/95 px-4 py-2.5 text-white shadow-2xl backdrop-blur-md"
      >
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold">{callerName} is calling…</p>
          <p className="text-[11px] text-[#25D366]">Call waiting ({incomingCall.kind})</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => callManager.rejectCall(incomingCall.callId)}
            className="rounded-full bg-[#ef233c] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#dc1d34]"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={() => {
              callManager.endCall();
              setTimeout(() => void callManager.acceptCall(incomingCall), 150);
            }}
            className="rounded-full bg-[#25D366] px-2.5 py-1 text-[11px] font-semibold text-[#04241a] hover:bg-[#20bd5a]"
          >
            End &amp; Answer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-label="Incoming call"
      style={INCOMING_WALLPAPER_STYLE}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0b141a] px-6 py-12 text-white sm:inset-auto sm:top-4 sm:left-1/2 sm:w-[min(94vw,390px)] sm:-translate-x-1/2 sm:rounded-3xl sm:border sm:border-white/10 sm:bg-[#111b21]/95 sm:p-6 sm:shadow-2xl sm:backdrop-blur-md"
    >
      <div className="flex flex-col items-center gap-1 text-center">
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
          <Lock className="size-3 text-[#25D366]" aria-hidden="true" />
          End-to-end encrypted
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#25D366]">
          {incomingCall.kind === 'video' ? (
            <Video className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Phone className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            Incoming allgood? {incomingCall.kind} call
            {isGroup && incomingCall.conversationName ? ` · ${incomingCall.conversationName}` : ''}
          </span>
        </p>
      </div>

      <div className="my-6 flex flex-col items-center text-center sm:my-5">
        <div className="relative mb-5 flex items-center justify-center sm:mb-3">
          <span
            className="absolute size-32 animate-ping rounded-full bg-[#25D366]/20 sm:size-28"
            aria-hidden="true"
          />
          <div className="relative rounded-full p-1 ring-2 ring-[#25D366]/70">
            <ChatAvatar
              name={callerName}
              seed={caller?.userId ?? incomingCall.callId}
              avatarUrl={caller?.avatarUrl}
              size="xl"
            />
          </div>
        </div>
        <h2 className="max-w-[85vw] truncate text-2xl font-semibold tracking-tight text-white sm:text-xl">
          {callerName}
        </h2>
        <p className="mt-1 text-sm text-white/65 sm:text-xs">Ringing…</p>
      </div>

      <div className="flex w-full max-w-xs items-center justify-around gap-6">
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => callManager.rejectCall(incomingCall.callId)}
            aria-label="Decline"
            className="inline-flex size-16 items-center justify-center rounded-full bg-[#ef233c] text-white shadow-xl transition-transform hover:scale-105 hover:bg-[#dc1d34] sm:size-14"
          >
            <PhoneOff className="size-6" aria-hidden="true" />
          </button>
          <span className="text-xs font-medium text-white/80">Decline</span>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => void callManager.acceptCall(incomingCall)}
            aria-label="Accept"
            className="inline-flex size-16 animate-pulse items-center justify-center rounded-full bg-[#25D366] text-[#04241a] shadow-xl transition-transform hover:scale-105 hover:bg-[#20bd5a] sm:size-14"
          >
            {incomingCall.kind === 'video' ? (
              <Video className="size-6" aria-hidden="true" />
            ) : (
              <Phone className="size-6" aria-hidden="true" />
            )}
          </button>
          <span className="text-xs font-medium text-white/80">Accept</span>
        </div>
      </div>
    </div>
  );
}
